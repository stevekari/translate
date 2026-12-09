import { useCallback, useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, ConnectionQuality } from 'livekit-client';
import { MeteredPeer } from '@metered-ca/realtime';
import api from '../api/axios';
import { useLanguage } from '../contexts/LanguageContext';
import { callSounds } from '../utils/callSounds';

// Debug flag – set to true to enable verbose logging
const DEBUG = true;

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:openrelay.metered.ca:80' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

const DEFAULT_FALLBACK_TURN_SERVERS = [
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:80?transport=tcp',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
      'turns:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

// Wait briefly for pre-pooled STUN/TURN relay candidates to embed directly into localDescription SDP
// while still allowing Trickle ICE to stream remaining candidates over WebSocket.
function waitForInitialIceGathering(peer, maxWaitMs = 800) {
  if (!peer || peer.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  const hasRelayOrReflexiveInSdp = () => {
    const sdp = peer.localDescription?.sdp || '';
    return /\btyp\s+relay\b/.test(sdp) || (/\btyp\s+srflx\b/.test(sdp) && peer.iceGatheringState === 'complete');
  };
  if (hasRelayOrReflexiveInSdp()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      peer.removeEventListener?.('icegatheringstatechange', onCheck);
      peer.removeEventListener?.('icecandidate', onCheck);
      resolve();
    };
    const onCheck = () => {
      if (peer.iceGatheringState === 'complete' || /\btyp\s+relay\b/.test(peer.localDescription?.sdp || '')) {
        done();
      }
    };
    const timer = window.setTimeout(done, maxWaitMs);
    peer.addEventListener?.('icegatheringstatechange', onCheck);
    peer.addEventListener?.('icecandidate', onCheck);
  });
}

function hasTurnServer(servers) {
  return Array.isArray(servers) && servers.some((server) =>
    (Array.isArray(server?.urls) ? server.urls : [server?.urls])
      .filter(Boolean)
      .some((url) => /^turns?:/i.test(String(url)))
  );
}

function mergeIceServers(...serverGroups) {
  const seen = new Set();
  return serverGroups.flat().filter((server) => {
    if (!server?.urls) return false;
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).slice().sort();
    const key = JSON.stringify([urls, server.username || '', server.credential || '']);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getIceCandidateKey(candidate) {
  return `${candidate.usernameFragment || ''}|${candidate.sdpMid || ''}|${candidate.sdpMLineIndex ?? ''}|${candidate.candidate}`;
}

function detectInitialLowDataMode() {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem('gio_low_data_mode');
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch (_) {}
  const conn = typeof navigator !== 'undefined'
    ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection)
    : null;
  if (conn?.saveData) return true;
  if (conn?.effectiveType && ['slow-2g', '2g', '3g'].includes(String(conn.effectiveType).toLowerCase())) {
    return true;
  }
  return false;
}

async function applyPeerEncodingProfile(peer, useLowData) {
  if (!peer || typeof peer.getSenders !== 'function') return;
  const senders = peer.getSenders() || [];
  for (const sender of senders) {
    if (!sender?.track || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
      continue;
    }
    try {
      const params = sender.getParameters() || {};
      if (!Array.isArray(params.encodings) || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (sender.track.kind === 'video') {
        params.encodings[0].maxBitrate = useLowData ? 140000 : 950000;
        params.encodings[0].maxFramerate = useLowData ? 15 : 30;
        params.encodings[0].scaleResolutionDownBy = useLowData ? 2.0 : 1.0;
      } else if (sender.track.kind === 'audio') {
        params.encodings[0].maxBitrate = useLowData ? 28000 : 48000;
        params.encodings[0].priority = 'high';
        params.encodings[0].networkPriority = 'high';
      }
      await sender.setParameters(params);
    } catch (_) {
      // Some browsers restrict changing certain RTP encoding fields; safe to ignore
    }
  }
}

let cachedIceServersPromise = null;
let cachedIceServersTimestamp = 0;

export async function fetchIceServersConfig(forceRefresh = false) {
  const now = Date.now();
  // Refresh dynamic ephemeral TURN credentials every 10 minutes
  if (!forceRefresh && cachedIceServersPromise && now - cachedIceServersTimestamp < 600000) {
    return cachedIceServersPromise;
  }

  cachedIceServersTimestamp = now;
  cachedIceServersPromise = (async () => {
    const servers = [...DEFAULT_STUN_SERVERS];

    // 1. Optional frontend-configured TURN overrides
    const envTurnUrls = (import.meta.env.VITE_TURN_URLS || import.meta.env.VITE_TURN_URL || '')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean);
    const envTurnUsername = import.meta.env.VITE_TURN_USERNAME;
    const envTurnCredential = import.meta.env.VITE_TURN_CREDENTIAL;
    if (envTurnUrls.length > 0 && envTurnUsername && envTurnCredential) {
      servers.unshift({
        urls: envTurnUrls,
        username: envTurnUsername,
        credential: envTurnCredential,
      });
    }

    // 2. Fetch backend dynamic ICE/TURN servers (Cloudflare / Metered / Coturn HMAC / OpenRelay fallback)
    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('ICE config timeout')), 8000)
      );
      const fetchJsonIceServers = async () => {
        for (const endpoint of ['/api/calls/ice-servers', '/calls/ice-servers']) {
          try {
            const candidateRes = await api.get(endpoint);
            if (Array.isArray(candidateRes?.data?.iceServers)) {
              return candidateRes;
            }
          } catch (_) {}
        }
        return null;
      };
      const res = await Promise.race([fetchJsonIceServers(), timeoutPromise]);
      const backendServers = res?.data?.iceServers;
      if (Array.isArray(backendServers) && backendServers.length > 0) {
        const mergedServers = mergeIceServers(backendServers, servers);
        if (!hasTurnServer(mergedServers)) {
          cachedIceServersPromise = null;
          console.warn('[WebRTCCall] No TURN relay from backend; appending OpenRelay fallback.');
          return mergeIceServers(mergedServers, DEFAULT_FALLBACK_TURN_SERVERS);
        }
        return mergedServers;
      }
    } catch (err) {
      cachedIceServersPromise = null;
      if (DEBUG) console.warn('[WebRTCCall] Using fallback STUN/OpenRelay TURN servers:', err?.message || err);
    }

    const fallbackServers = hasTurnServer(servers)
      ? servers
      : mergeIceServers(servers, DEFAULT_FALLBACK_TURN_SERVERS);
    return fallbackServers;
  })();

  return cachedIceServersPromise;
}

export async function runWebRtcRelayDiagnostic() {
  const report = {
    isSecureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false,
    hasMediaDevices: typeof navigator !== 'undefined' ? Boolean(navigator.mediaDevices?.getUserMedia) : false,
    micPermissionOk: false,
    turnProvider: 'unknown',
    hasDedicatedTurn: false,
    iceServersCount: 0,
    hostCandidates: 0,
    srflxCandidates: 0,
    relayCandidates: 0,
    relayLoopbackOk: false,
    errors: [],
  };

  if (typeof RTCPeerConnection === 'undefined') {
    report.errors.push('WebRTC RTCPeerConnection is not supported in this browser.');
    return report;
  }

  let backendServers = [];
  for (const endpoint of ['/api/calls/ice-servers', '/calls/ice-servers']) {
    try {
      const res = await api.get(endpoint, { timeout: 8000 });
      if (Array.isArray(res?.data?.iceServers)) {
        backendServers = res.data.iceServers;
        report.turnProvider = res.data.turnProvider || (res.data.hasTurn ? 'turn' : 'stun-only');
        report.hasDedicatedTurn = Boolean(res.data.hasDedicatedTurn);
        break;
      }
    } catch (_) {}
  }

  const iceServers = backendServers.length > 0
    ? mergeIceServers(backendServers, DEFAULT_STUN_SERVERS)
    : await fetchIceServersConfig(true);
  report.iceServersCount = iceServers.length;

  try {
    if (navigator.permissions?.query) {
      const micPerm = await navigator.permissions.query({ name: 'microphone' }).catch(() => null);
      report.micPermissionOk = micPerm?.state === 'granted' || micPerm?.state === 'prompt';
    } else {
      report.micPermissionOk = report.hasMediaDevices;
    }
  } catch (_) {
    report.micPermissionOk = report.hasMediaDevices;
  }

  // Test real ICE candidate gathering (host, srflx, relay) and loopback TURN relay data channel
  await new Promise((resolve) => {
    let settled = false;
    let pc1 = null;
    let pc2 = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      try { pc1?.close(); } catch (_) {}
      try { pc2?.close(); } catch (_) {}
      resolve();
    };

    const timer = window.setTimeout(finish, 5500);
    try {
      const pc1Queue = [];
      const pc2Queue = [];
      pc1 = new RTCPeerConnection({ iceServers, iceTransportPolicy: 'all' });
      pc2 = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy: hasTurnServer(iceServers) ? 'relay' : 'all',
      });
      const dc = pc1.createDataChannel('relay-probe');
      dc.onopen = () => {
        report.relayLoopbackOk = true;
        window.clearTimeout(timer);
        finish();
      };

      pc1.onicecandidate = (e) => {
        const cand = e.candidate?.candidate;
        if (!cand) return;
        const typ = cand.match(/\btyp\s+(\w+)/)?.[1];
        if (typ === 'host') report.hostCandidates += 1;
        else if (typ === 'srflx') report.srflxCandidates += 1;
        else if (typ === 'relay') report.relayCandidates += 1;
        if (pc2?.remoteDescription) {
          pc2.addIceCandidate(e.candidate).catch(() => {});
        } else {
          pc2Queue.push(e.candidate);
        }
      };

      pc2.onicecandidate = (e) => {
        const cand = e.candidate?.candidate;
        if (!cand) return;
        const typ = cand.match(/\btyp\s+(\w+)/)?.[1];
        if (typ === 'relay') report.relayCandidates += 1;
        if (pc1?.remoteDescription) {
          pc1.addIceCandidate(e.candidate).catch(() => {});
        } else {
          pc1Queue.push(e.candidate);
        }
      };

      pc1.createOffer()
        .then((offer) => pc1.setLocalDescription(offer).then(() => offer))
        .then((offer) => pc2.setRemoteDescription(offer))
        .then(() => Promise.all(pc2Queue.splice(0).map((c) => pc2.addIceCandidate(c).catch(() => {}))))
        .then(() => pc2.createAnswer())
        .then((answer) => pc2.setLocalDescription(answer).then(() => answer))
        .then((answer) => pc1.setRemoteDescription(answer))
        .then(() => Promise.all(pc1Queue.splice(0).map((c) => pc1.addIceCandidate(c).catch(() => {}))))
        .catch((err) => {
          report.errors.push(err?.message || 'ICE diagnostic probe failed');
          window.clearTimeout(timer);
          finish();
        });
    } catch (err) {
      report.errors.push(err?.message || 'Could not start ICE diagnostic');
      window.clearTimeout(timer);
      finish();
    }
  });

  return report;
}

async function fetchMeteredCallSession(room, peerId) {
  const envPublicKey = (import.meta.env.VITE_METERED_PUBLIC_KEY || '').trim();
  const envAppId = (import.meta.env.VITE_METERED_APP_ID || '').trim();
  for (const endpoint of ['/api/mint-call-token', '/mint-call-token', '/api/calls/mint-call-token']) {
    try {
      const res = await api.post(endpoint, { room, peerId }, { timeout: 6000 });
      if (res?.data && typeof res.data === 'object') {
        if (res.data.enabled && (res.data.token || res.data.apiKey) && res.data.channel) {
          return res.data;
        }
        break;
      }
    } catch (_) {}
  }
  if (envPublicKey) {
    const channel = envAppId && !String(room).startsWith('app_') ? `${envAppId}/${room}` : room;
    return { enabled: true, mode: 'publicKey', apiKey: envPublicKey, channel };
  }
  return { enabled: false };
}

async function fetchLiveKitCallSession(roomName, participantName) {
  const envUrl = (import.meta.env?.VITE_LIVEKIT_URL || '').trim();
  for (const endpoint of ['/api/livekit/token', '/livekit/token']) {
    try {
      const res = await api.post(
        endpoint,
        {
          roomName,
          participantName,
          participantIdentity: participantName,
        },
        { timeout: 6000 }
      );
      if (res?.data?.token) {
        const serverUrl = (res.data.serverUrl || res.data.url || envUrl || '').trim();
        if (serverUrl) {
          return {
            enabled: true,
            token: res.data.token,
            serverUrl,
            roomName: res.data.roomName || roomName,
          };
        }
      }
      if (res?.data && res.data.enabled === false) {
        return { enabled: false };
      }
    } catch (err) {
      if (err?.response?.status === 503 || err?.response?.status === 400) {
        return { enabled: false };
      }
    }
  }
  return { enabled: false };
}

export function useWebRTCCall({
  conversationId,
  currentUserId,
  sendSignal,
  onSignal,
  socketConnected = true,
  autoAccept = false,
  initialOffer = null,
}) {
  const { t } = useLanguage();
  const peerRef = useRef(null);
  const livekitRoomRef = useRef(null);
  const dataChannelRef = useRef(null);
  const meteredPeerRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const callIdRef = useRef(null);
  const pendingIceCandidatesRef = useRef([]);
  const seenCandidatesRef = useRef(new Set());
  const handledEventsRef = useRef(new Set());
  const timeoutRef = useRef(null);
  const iceRestartTimerRef = useRef(null);
  const iceRestartAnswerTimeoutRef = useRef(null);
  const disconnectGraceTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const weakPacketStreakRef = useRef(0);
  const prevStatsSnapshotRef = useRef({ packetsLost: 0, packetsReceived: 0 });
  const iceRestartInProgressRef = useRef(false);
  const lastIceRestartAtRef = useRef(0);
  const lastIceRestartRequestAtRef = useRef(0);
  const currentFacingModeRef = useRef('user');
  const callerIdRef = useRef(null);
  const isCallerRef = useRef(false);
  const autoAcceptExecutedRef = useRef(false);
  const acceptingCallIdRef = useRef(null);
  const isMountedRef = useRef(true);
  const unmountEndTimerRef = useRef(null);
  const currentUserIdRef = useRef(currentUserId);
  const lastPolledSignalSeqRef = useRef(0);
  const iceServersRef = useRef([...DEFAULT_STUN_SERVERS, ...DEFAULT_FALLBACK_TURN_SERVERS]);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  const [callState, setCallState] = useState('idle'); // 'idle' | 'calling' | 'incoming' | 'connecting' | 'connected'
  const [callType, setCallType] = useState(null); // 'voice' | 'video'
  const [isRinging, setIsRinging] = useState(true);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [error, setError] = useState('');
  const [isMutedAudio, setIsMutedAudio] = useState(false);
  const [isMutedVideo, setIsMutedVideo] = useState(false);
  const [isRemoteVideoMuted, setIsRemoteVideoMuted] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [lowDataMode, setLowDataMode] = useState(() => detectInitialLowDataMode());
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [autoVoiceProtected, setAutoVoiceProtected] = useState(false);
  const [remoteCaption, setRemoteCaption] = useState(null);
  const [networkStats, setNetworkStats] = useState({
    quality: 'good', // 'excellent' | 'good' | 'weak' | 'reconnecting'
    rttMs: null,
    packetLossPct: 0,
    transportMode: 'auto', // 'p2p' | 'relay' | 'auto'
  });

  const callStateRef = useRef(callState);
  const callTypeRef = useRef(callType);
  const sendSignalRef = useRef(sendSignal);
  const lowDataModeRef = useRef(lowDataMode);

  useEffect(() => {
    lowDataModeRef.current = lowDataMode;
  }, [lowDataMode]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    callTypeRef.current = callType;
  }, [callType]);

  useEffect(() => {
    sendSignalRef.current = sendSignal;
  }, [sendSignal]);

  const log = (...args) => {
    if (DEBUG) console.log('[WebRTCCall]', ...args);
  };

  const stopCallSounds = useCallback(() => {
    callSounds.stop();
  }, []);

  // Pre-warm dynamic ICE/TURN servers on mount so starting/answering calls is instantaneous
  useEffect(() => {
    fetchIceServersConfig().catch(() => {});
  }, []);

  // Reset call state cleanly if switching between conversations without unmounting
  const prevConvIdRef = useRef(conversationId);
  useEffect(() => {
    if (String(prevConvIdRef.current) !== String(conversationId)) {
      prevConvIdRef.current = conversationId;
      stopCallSounds();
      try { livekitRoomRef.current?.disconnect?.(); } catch (_) {}
      livekitRoomRef.current = null;
      try { dataChannelRef.current?.close?.(); } catch (_) {}
      dataChannelRef.current = null;
      try { meteredPeerRef.current?.close?.(); } catch (_) {}
      meteredPeerRef.current = null;
      peerRef.current?.close();
      peerRef.current = null;
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      remoteStreamRef.current = null;
      setLocalStream(null);
      setRemoteStream(null);
      setError('');
      setConnectionFailed(false);
      setAutoVoiceProtected(false);
      setRemoteCaption(null);
      callStateRef.current = 'idle';
      setCallState('idle');
      callTypeRef.current = null;
      setCallType(null);
      pendingOfferRef.current = null;
      pendingIceCandidatesRef.current = [];
      seenCandidatesRef.current.clear();
      handledEventsRef.current.clear();
      callIdRef.current = null;
      isCallerRef.current = false;
      autoAcceptExecutedRef.current = false;
      acceptingCallIdRef.current = null;
    }
  }, [conversationId, stopCallSounds]);

  const closePeer = useCallback((notify = true) => {
    const activeCallId = callIdRef.current || pendingOfferRef.current?.callId;
    const currentStatus = callStateRef.current;
    log('Closing peer, notify:', notify, 'activeCallId:', activeCallId, 'state:', currentStatus);
    stopCallSounds();
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (iceRestartTimerRef.current) {
      window.clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
    if (iceRestartAnswerTimeoutRef.current) {
      window.clearTimeout(iceRestartAnswerTimeoutRef.current);
      iceRestartAnswerTimeoutRef.current = null;
    }
    if (disconnectGraceTimerRef.current) {
      window.clearTimeout(disconnectGraceTimerRef.current);
      disconnectGraceTimerRef.current = null;
    }
    reconnectAttemptsRef.current = 0;
    weakPacketStreakRef.current = 0;
    iceRestartInProgressRef.current = false;
    if (notify && activeCallId) {
      sendSignalRef.current?.({
        callType: 'call-end',
        callId: activeCallId,
        callerId: callerIdRef.current || pendingOfferRef.current?.callerId || currentUserId,
        mediaType: callTypeRef.current || pendingOfferRef.current?.mediaType || 'voice',
        status: currentStatus === 'connected' ? 'completed' : 'missed',
      });
      callSounds.playEndedSound();
    }
    try { livekitRoomRef.current?.disconnect?.(); } catch (_) {}
    livekitRoomRef.current = null;
    try { dataChannelRef.current?.close?.(); } catch (_) {}
    dataChannelRef.current = null;
    try { meteredPeerRef.current?.close?.(); } catch (_) {}
    meteredPeerRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    remoteStreamRef.current = null;
    callStateRef.current = 'idle';
    setCallState('idle');
    callTypeRef.current = null;
    setCallType(null);
    setIsRinging(false);
    setIsMutedAudio(false);
    setIsMutedVideo(false);
    setIsRemoteVideoMuted(false);
    setConnectionFailed(false);
    setAutoVoiceProtected(false);
    setRemoteCaption(null);
    setNetworkStats({ quality: 'good', rttMs: null, packetLossPct: 0, transportMode: 'auto' });
    pendingOfferRef.current = null;
    pendingIceCandidatesRef.current = [];
    seenCandidatesRef.current.clear();
    handledEventsRef.current.clear();
    callIdRef.current = null;
    isCallerRef.current = false;
    autoAcceptExecutedRef.current = false;
    acceptingCallIdRef.current = null;
  }, [stopCallSounds, currentUserId]);

  const getVideoTrackOnly = useCallback(async (facingMode = 'user', avoidDeviceId = null) => {
    log('Getting video-only track for facingMode:', facingMode);
    const takeVideoTrack = (stream) => {
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((item) => item.stop());
        return null;
      }
      const settings = track.getSettings?.() || {};
      if (avoidDeviceId && settings.deviceId && settings.deviceId === avoidDeviceId) {
        stream.getTracks().forEach((item) => item.stop());
        return null;
      }
      if (settings.facingMode && settings.facingMode !== facingMode) {
        stream.getTracks().forEach((item) => item.stop());
        return null;
      }
      return { stream, track };
    };

    // On mobile, an ideal facingMode is only a hint and may silently return
    // the camera already in use. Prefer an exact front/back request first.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { exact: facingMode } },
      });
      const result = takeVideoTrack(stream);
      if (result) return result;
    } catch (e0) {
      log('Exact facingMode request failed, trying ideal:', e0);
    }

    // 1. Try ideal facingMode with standard mobile resolution
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
      });
      const result = takeVideoTrack(stream);
      if (result) return result;
    } catch (e1) {
      log('Ideal facingMode failed, trying basic facingMode:', e1);
    }

    // 2. Try exact/simple facingMode constraint
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode },
      });
      const result = takeVideoTrack(stream);
      if (result) return result;
    } catch (e2) {
      log('Basic facingMode failed, trying enumerateDevices:', e2);
    }

    // 3. Fallback: enumerate video inputs and select matching deviceId
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');
      if (videoDevices.length > 0) {
        let chosen = videoDevices.find((d) => d.deviceId !== avoidDeviceId && (
          facingMode === 'environment'
            ? /back|rear|environment/i.test(d.label)
            : /front|user/i.test(d.label)
        ));
        if (!chosen && !avoidDeviceId) {
          chosen = facingMode === 'environment' && videoDevices.length > 1
            ? videoDevices[1]
            : videoDevices[0];
        }
        if (!chosen && avoidDeviceId) {
          chosen = videoDevices.find((d) => d.deviceId && d.deviceId !== avoidDeviceId);
        }
        if (chosen?.deviceId) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { deviceId: { exact: chosen.deviceId } },
          });
          const result = takeVideoTrack(stream);
          if (result) return result;
        }
      }
    } catch (e3) {
      log('enumerateDevices fallback failed:', e3);
    }

    // 4. Final fallback: simple video: true
    try {
      if (avoidDeviceId) return { stream: null, track: null };
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
      const result = takeVideoTrack(stream);
      if (result) return result;
    } catch (e4) {
      log('Final video fallback failed:', e4);
    }

    return { stream: null, track: null };
  }, []);

  const getMediaStream = useCallback(async (type, facingMode = 'user') => {
    log('Getting media stream for', type, 'facingMode', facingMode);
    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    };

    if (type === 'video') {
      const lowData = lowDataModeRef.current;
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: {
            facingMode: { ideal: facingMode },
            width: lowData ? { ideal: 480, max: 640 } : { ideal: 1280, max: 1920 },
            height: lowData ? { ideal: 360, max: 480 } : { ideal: 720, max: 1080 },
            frameRate: lowData ? { ideal: 15, max: 20 } : { ideal: 30, max: 30 },
          },
        });
      } catch (err) {
        log('Advanced video constraints failed, trying basic facingMode:', err);
        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: { facingMode: { ideal: facingMode } },
          });
        } catch (facingErr) {
          log('FacingMode video constraints failed, trying basic video:', facingErr);
          try {
            return await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: true,
            });
          } catch (basicErr) {
            log('Strict audio+video constraints failed, trying relaxed audio+video:', basicErr);
            try {
              return await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: true,
              });
            } catch (noCamErr) {
              log('Camera unavailable, falling back to voice audio only:', noCamErr);
              return await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: false,
              });
            }
          }
        }
      }
    }

    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });
    } catch (audioErr) {
      log('Basic audio fallback:', audioErr);
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
    }
  }, []);

  const triggerRealIceRestart = useCallback(async (forceRelay = false) => {
    const peer = peerRef.current;
    if (!peer || !callIdRef.current) return;
    if (!isCallerRef.current) return; // Caller initiates ICE restart to prevent offer glare
    if (peer.signalingState !== 'stable') {
      window.setTimeout(() => {
        if (peerRef.current === peer && peer.signalingState === 'stable' && !iceRestartInProgressRef.current) {
          triggerRealIceRestart(forceRelay);
        }
      }, 900);
      return;
    }
    if (iceRestartInProgressRef.current) return;
    if (Date.now() - lastIceRestartAtRef.current < 4000) return;

    iceRestartInProgressRef.current = true;
    lastIceRestartAtRef.current = Date.now();
    try {
      let useRelay = Boolean(forceRelay);
      if (forceRelay && typeof peer.setConfiguration === 'function') {
        try {
          cachedIceServersPromise = null;
          const freshServers = await fetchIceServersConfig();
          iceServersRef.current = freshServers;
          const canRelay = hasTurnServer(freshServers);
          useRelay = canRelay;
          peer.setConfiguration({
            iceServers: freshServers,
            iceTransportPolicy: canRelay ? 'relay' : 'all',
            iceCandidatePoolSize: 10,
            bundlePolicy: 'max-bundle',
            rtcpMuxPolicy: 'require',
          });
          log('Switched peer ICE transport policy to', canRelay ? 'relay (TURN)' : 'all');
        } catch (cfgErr) {
          log('Could not reconfigure ICE servers for relay fallback:', cfgErr);
        }
      }
      log('Performing real ICE restart offer across networks, forceRelay:', useRelay);
      const offer = await peer.createOffer({ iceRestart: true });
      await peer.setLocalDescription(offer);
      await waitForInitialIceGathering(peer, 750);
      sendSignalRef.current?.({
        callType: 'call-offer',
        callId: callIdRef.current,
        callerId: callerIdRef.current || currentUserId,
        mediaType: callTypeRef.current || 'voice',
        renegotiate: true,
        forceRelay: useRelay,
        offer: peer.localDescription || offer,
      });
      if (iceRestartAnswerTimeoutRef.current) {
        window.clearTimeout(iceRestartAnswerTimeoutRef.current);
      }
      iceRestartAnswerTimeoutRef.current = window.setTimeout(() => {
        iceRestartAnswerTimeoutRef.current = null;
        iceRestartInProgressRef.current = false;
        if (peerRef.current === peer && peer.signalingState === 'have-local-offer') {
          peer.setLocalDescription({ type: 'rollback' }).catch(() => {});
          setError('Could not reconnect. Check your internet connection or TURN relay server.');
        }
      }, 12000);
    } catch (err) {
      if (peer.signalingState === 'have-local-offer') {
        await peer.setLocalDescription({ type: 'rollback' }).catch(() => {});
      }
      iceRestartInProgressRef.current = false;
      log('ICE restart offer failed:', err);
    }
  }, [currentUserId]);

  const requestIceRestart = useCallback((forceRelay = false) => {
    const peer = peerRef.current;
    if (!peer || !callIdRef.current) return;
    if (isCallerRef.current) {
      triggerRealIceRestart(forceRelay);
      return;
    }
    if (Date.now() - lastIceRestartRequestAtRef.current < 4000) return;
    lastIceRestartRequestAtRef.current = Date.now();
    sendSignalRef.current?.({
      callType: 'call-ice-restart-request',
      callId: callIdRef.current,
      forceRelay: Boolean(forceRelay),
    });
  }, [triggerRealIceRestart]);

  // Mobile browsers often keep the page online while changing Wi-Fi/mobile
  // network routes. Ask the caller to refresh ICE candidates after a route change.
  useEffect(() => {
    let timer = null;
    const requestRestart = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        requestIceRestart();
      }, 800);
    };
    const network = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    window.addEventListener('online', requestRestart);
    network?.addEventListener?.('change', requestRestart);
    return () => {
      window.removeEventListener('online', requestRestart);
      network?.removeEventListener?.('change', requestRestart);
      if (timer) window.clearTimeout(timer);
    };
  }, [requestIceRestart]);

  const createPeer = useCallback(async (type, remoteOffer = null) => {
    log('Creating peer for type', type, 'hasRemoteOffer:', Boolean(remoteOffer));
    const [stream, iceServers] = await Promise.all([
      getMediaStream(type, currentFacingModeRef.current),
      fetchIceServersConfig(),
    ]);
    iceServersRef.current = iceServers;
    log('Acquired local media stream & ICE servers:', iceServers.length);

    const peer = new RTCPeerConnection({
      iceServers,
      iceTransportPolicy: 'all',
      iceCandidatePoolSize: 10,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    peer.onicecandidate = (event) => {
      if (event.candidate && event.candidate.candidate) {
        const candidateType = event.candidate.candidate.match(/\btyp\s+(\w+)/)?.[1] || 'unknown';
        log('Sending ICE candidate type:', candidateType);
        sendSignalRef.current?.({
          callType: 'ice-candidate',
          callId: callIdRef.current || pendingOfferRef.current?.callId,
          candidate: event.candidate.toJSON ? event.candidate.toJSON() : {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
          },
        });
      }
    };

    peer.onicecandidateerror = (event) => {
      if (DEBUG && event?.errorCode) {
        log('ICE candidate error:', event.errorCode, event.url || '', event.errorText || '');
      }
    };

    peer.ontrack = (event) => {
      log('Received remote track', event.track.kind, 'id:', event.track.id, 'muted:', event.track.muted);
      const isIceConnected =
        peer.iceConnectionState === 'connected' ||
        peer.iceConnectionState === 'completed' ||
        peer.connectionState === 'connected';

      if (event.track.kind === 'video' && (type === 'video' || !event.track.muted)) {
        callTypeRef.current = 'video';
        setCallType('video');
      }

      if (isIceConnected || !event.track.muted) {
        stopCallSounds();
        setIsRinging(false);
        if (callStateRef.current !== 'connected' && isIceConnected) {
          callStateRef.current = 'connected';
          setCallState('connected');
        }
      }

      if (!remoteStreamRef.current) {
        remoteStreamRef.current = new MediaStream();
      }
      try {
        event.track.enabled = true;
      } catch (_) {}
      const staleTracks = remoteStreamRef.current
        .getTracks()
        .filter((existing) => existing.kind === event.track.kind && existing.id !== event.track.id);
      staleTracks.forEach((stale) => {
        remoteStreamRef.current.removeTrack(stale);
      });
      const alreadyHasTrack = remoteStreamRef.current
        .getTracks()
        .some((existing) => existing.id === event.track.id);
      if (!alreadyHasTrack) {
        remoteStreamRef.current.addTrack(event.track);
      }

      const publishRemoteStream = () => {
        if (!remoteStreamRef.current) return;
        // Always emit a new MediaStream reference so React re-renders CallPanel immediately when video arrives
        setRemoteStream(new MediaStream(remoteStreamRef.current.getTracks()));
      };

      event.track.onunmute = () => {
        log('Remote track unmuted:', event.track.kind);
        stopCallSounds();
        setIsRinging(false);
        if (event.track.kind === 'video') {
          setIsRemoteVideoMuted(false);
          callTypeRef.current = 'video';
          setCallType('video');
        }
        if (peer.iceConnectionState !== 'failed' && peer.iceConnectionState !== 'closed') {
          callStateRef.current = 'connected';
          setCallState('connected');
        }
        publishRemoteStream();
      };
      event.track.onmute = publishRemoteStream;
      event.track.onended = publishRemoteStream;
      publishRemoteStream();
    };

    peer.oniceconnectionstatechange = () => {
      const state = peer.iceConnectionState;
      log('ICE connection state changed to', state);
      if (state === 'connected' || state === 'completed') {
        iceRestartInProgressRef.current = false;
        reconnectAttemptsRef.current = 0;
        if (iceRestartAnswerTimeoutRef.current) {
          window.clearTimeout(iceRestartAnswerTimeoutRef.current);
          iceRestartAnswerTimeoutRef.current = null;
        }
        if (iceRestartTimerRef.current) {
          window.clearTimeout(iceRestartTimerRef.current);
          iceRestartTimerRef.current = null;
        }
        if (disconnectGraceTimerRef.current) {
          window.clearTimeout(disconnectGraceTimerRef.current);
          disconnectGraceTimerRef.current = null;
        }
        if (timeoutRef.current) {
          window.clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
        setConnectionFailed(false);
        setError('');
        setNetworkStats((prev) => ({
          ...prev,
          quality: prev.quality === 'reconnecting' ? 'good' : prev.quality,
        }));
        callStateRef.current = 'connected';
        setCallState('connected');
        setIsRinging(false);
        stopCallSounds();
        applyPeerEncodingProfile(peer, lowDataModeRef.current);
        // Re-emit remoteStream once ICE completes so any paused/pending video element starts playback immediately
        if (remoteStreamRef.current) {
          setRemoteStream(new MediaStream(remoteStreamRef.current.getTracks()));
        }
      } else if (state === 'checking') {
        if (!iceRestartTimerRef.current) {
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (peerRef.current === peer && peer.iceConnectionState === 'checking') {
              log('ICE still checking across networks after 5s, switching to TURN relay');
              requestIceRestart(true);
            }
          }, 5000);
        }
      } else if (state === 'disconnected' || state === 'failed') {
        // Low-Internet resilience: NEVER disconnect immediately on unstable international networks.
        // Keep the call open for up to 45s while performing progressive TURN relay ICE restarts.
        setNetworkStats((prev) => ({ ...prev, quality: 'reconnecting' }));
        setError(
          state === 'failed'
            ? 'Weak internet — reconnecting via TURN relay...'
            : 'Unstable connection — holding call & reconnecting...'
        );

        const scheduleProgressiveRetry = (delayMs) => {
          if (iceRestartTimerRef.current) {
            window.clearTimeout(iceRestartTimerRef.current);
          }
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (
              peerRef.current === peer &&
              (peer.iceConnectionState === 'disconnected' || peer.iceConnectionState === 'failed')
            ) {
              reconnectAttemptsRef.current += 1;
              requestIceRestart(true);
              if (reconnectAttemptsRef.current < 4) {
                scheduleProgressiveRetry(reconnectAttemptsRef.current * 6000);
              }
            }
          }, delayMs);
        };

        scheduleProgressiveRetry(state === 'failed' ? 800 : 3200);

        if (!disconnectGraceTimerRef.current) {
          disconnectGraceTimerRef.current = window.setTimeout(() => {
            disconnectGraceTimerRef.current = null;
            if (
              peerRef.current === peer &&
              (peer.iceConnectionState === 'disconnected' || peer.iceConnectionState === 'failed')
            ) {
              setConnectionFailed(true);
              setError('Connection lost due to weak internet. Tap Retry to reconnect.');
            }
          }, 45000);
        }
      }
    };

    peer.onconnectionstatechange = () => {
      const state = peer.connectionState;
      log('Connection state changed to', state);
      if (state === 'connected') {
        setError('');
        callStateRef.current = 'connected';
        setCallState('connected');
        setIsRinging(false);
        stopCallSounds();
        callSounds.playConnectedSound();
      } else if (state === 'failed') {
        log('Peer connection failed, requesting TURN relay ICE restart');
        setError('Reconnecting via TURN relay...');
        requestIceRestart(true);
      }
    };

    const bindDataChannel = (channel) => {
      if (!channel) return;
      dataChannelRef.current = channel;
      channel.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload?.type === 'caption' && payload.text) {
            setRemoteCaption({
              text: payload.text,
              lang: payload.lang || 'auto',
              isFinal: payload.isFinal !== false,
              timestamp: Date.now(),
            });
          } else if (payload?.type === 'low-data-notice') {
            log('Remote peer enabled low-internet mode');
          }
        } catch (_) {}
      };
    };

    peer.ondatachannel = (event) => {
      if (event?.channel) {
        log('RTCDataChannel received from remote peer:', event.channel.label);
        bindDataChannel(event.channel);
      }
    };

    // CRITICAL RFC 8829 rule:
    // If Callee has remoteOffer, apply setRemoteDescription BEFORE attaching local tracks so m-lines match 1-to-1.
    if (remoteOffer) {
      await peer.setRemoteDescription(new RTCSessionDescription(remoteOffer));
      const transceivers = peer.getTransceivers ? peer.getTransceivers() : [];
      for (const track of stream.getTracks()) {
        track.enabled = true;
        const matchingTransceiver = transceivers.find(
          (tr) => tr.receiver?.track?.kind === track.kind && !tr.sender?.track
        );
        if (matchingTransceiver?.sender && typeof matchingTransceiver.sender.replaceTrack === 'function') {
          await matchingTransceiver.sender.replaceTrack(track);
          if (typeof matchingTransceiver.sender.setStreams === 'function') {
            matchingTransceiver.sender.setStreams(stream);
          }
          try {
            matchingTransceiver.direction = 'sendrecv';
          } catch (_) {}
        } else {
          peer.addTrack(track, stream);
        }
      }
    } else {
      stream.getTracks().forEach((track) => {
        track.enabled = true;
        peer.addTrack(track, stream);
      });
    }

    // Caller creates bidirectional video transceiver + RTCDataChannel (for instant P2P live subtitles & control)
    if (!remoteOffer) {
      const hasVideoSender = peer.getSenders?.().some((s) => s.track?.kind === 'video');
      if (!hasVideoSender && typeof peer.addTransceiver === 'function') {
        try {
          peer.addTransceiver('video', { direction: 'sendrecv' });
        } catch (tErr) {
          log('Transceiver add error:', tErr);
        }
      }
      if (typeof peer.createDataChannel === 'function') {
        try {
          const dc = peer.createDataChannel('gio-call-data', { ordered: true });
          bindDataChannel(dc);
        } catch (dcErr) {
          log('RTCDataChannel creation skipped:', dcErr);
        }
      }
    }

    applyPeerEncodingProfile(peer, lowDataModeRef.current);

    peerRef.current = peer;
    localStreamRef.current = stream;
    setLocalStream(stream);
    callTypeRef.current = type;
    setCallType(type);
    return peer;
  }, [getMediaStream, stopCallSounds, requestIceRestart]);

  const addIceCandidateSafe = useCallback(async (peer, rawCandidate) => {
    if (!peer || !rawCandidate || !rawCandidate.candidate) return;
    let candidate;
    try {
      candidate = rawCandidate instanceof RTCIceCandidate
        ? rawCandidate
        : new RTCIceCandidate(rawCandidate);
    } catch (err) {
      log('Ignoring invalid ICE candidate:', err?.name || err);
      return;
    }

    const key = getIceCandidateKey(candidate);
    if (seenCandidatesRef.current.has(key)) return;

    const isQueued = pendingIceCandidatesRef.current.some(
      (pendingCandidate) => getIceCandidateKey(pendingCandidate) === key
    );
    if (!peer.remoteDescription?.type || isQueued) {
      if (!isQueued) pendingIceCandidatesRef.current.push(candidate);
      return;
    }

    try {
      await peer.addIceCandidate(candidate);
      seenCandidatesRef.current.add(key);
    } catch (err) {
      log('ICE candidate deferred until remote description is updated:', err?.name || err);
      if (!isQueued) pendingIceCandidatesRef.current.push(candidate);
    }
  }, []);

  const flushPendingIceCandidates = useCallback(async (peer) => {
    const pendingCandidates = pendingIceCandidatesRef.current;
    pendingIceCandidatesRef.current = [];
    for (const candidate of pendingCandidates) {
      await addIceCandidateSafe(peer, candidate);
    }
  }, [addIceCandidateSafe]);

  const createMeteredPeerSession = useCallback(async (type, roomName) => {
    const peerId = `user-${currentUserIdRef.current || 'peer'}-${Date.now().toString(36)}`;
    const session = await fetchMeteredCallSession(roomName, peerId);
    if (!session?.enabled || !session.channel) {
      return null;
    }

    const stream = await getMediaStream(type, currentFacingModeRef.current);
    let initialCachedToken = session.token || null;

    const mPeer = new MeteredPeer(
      session.mode === 'publicKey'
        ? { apiKey: session.apiKey }
        : {
            tokenProvider: async () => {
              if (initialCachedToken) {
                const tok = initialCachedToken;
                initialCachedToken = null;
                return tok;
              }
              for (const ep of ['/api/mint-call-token', '/mint-call-token', '/api/calls/mint-call-token']) {
                try {
                  const r = await api.post(ep, { room: session.channel, peerId }, { timeout: 6000 });
                  if (r?.data?.token) return r.data.token;
                } catch (_) {}
              }
              throw new Error('token mint failed');
            },
          }
    );

    const publishMergedRemoteTrack = (track) => {
      if (!track) return;
      if (!remoteStreamRef.current) {
        remoteStreamRef.current = new MediaStream();
      }
      try {
        track.enabled = true;
      } catch (_) {}
      const stale = remoteStreamRef.current
        .getTracks()
        .filter((existing) => existing.kind === track.kind && existing.id !== track.id);
      stale.forEach((s) => remoteStreamRef.current.removeTrack(s));
      const exists = remoteStreamRef.current.getTracks().some((existing) => existing.id === track.id);
      if (!exists) {
        remoteStreamRef.current.addTrack(track);
      }
      if (track.kind === 'video') {
        setIsRemoteVideoMuted(false);
        callTypeRef.current = 'video';
        setCallType('video');
      }
      const emit = () => {
        if (remoteStreamRef.current) {
          setRemoteStream(new MediaStream(remoteStreamRef.current.getTracks()));
        }
      };
      track.onunmute = () => {
        if (track.kind === 'video') {
          setIsRemoteVideoMuted(false);
          callTypeRef.current = 'video';
          setCallType('video');
        }
        emit();
      };
      track.onmute = emit;
      track.onended = emit;
      emit();
    };

    const markConnected = () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setError('');
      stopCallSounds();
      setIsRinging(false);
      if (callStateRef.current !== 'connected') {
        callStateRef.current = 'connected';
        setCallState('connected');
        callSounds.playConnectedSound();
      }
    };

    mPeer.on('peer-joined', ({ peer: remote }) => {
      log('MeteredPeer remote joined:', remote.id);
      remote.on('stream-added', ({ stream: rStream }) => {
        markConnected();
        rStream.getTracks().forEach((tr) => publishMergedRemoteTrack(tr));
      });
      remote.on('track', ({ track }) => {
        markConnected();
        publishMergedRemoteTrack(track);
      });
      remote.on('state-change', ({ to }) => {
        log('MeteredPeer remote state:', to);
        if (to === 'connected') {
          markConnected();
        }
      });
    });

    mPeer.on('error', ({ err }) => {
      log('MeteredPeer error:', err?.message || err);
    });

    mPeer.addStream(stream, { role: 'camera', label: type === 'video' ? 'front cam' : 'voice' });
    await mPeer.join(session.channel);

    meteredPeerRef.current = mPeer;
    localStreamRef.current = stream;
    setLocalStream(stream);
    callTypeRef.current = type;
    setCallType(type);
    return { mPeer, channel: session.channel };
  }, [getMediaStream, stopCallSounds]);

  const createLiveKitRoomSession = useCallback(async (type, roomName) => {
    const participantLabel = `user-${currentUserIdRef.current || 'peer'}`;
    const session = await fetchLiveKitCallSession(roomName, participantLabel);
    if (!session?.enabled || !session.token || !session.serverUrl) {
      return null;
    }

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });

    const syncLocalTracks = () => {
      const tracks = [];
      room.localParticipant?.audioTrackPublications?.forEach((pub) => {
        if (pub?.track?.mediaStreamTrack && pub.track.mediaStreamTrack.readyState !== 'ended') {
          tracks.push(pub.track.mediaStreamTrack);
        }
      });
      room.localParticipant?.videoTrackPublications?.forEach((pub) => {
        if (pub?.track?.mediaStreamTrack && pub.track.mediaStreamTrack.readyState !== 'ended') {
          tracks.push(pub.track.mediaStreamTrack);
        }
      });
      const stream = new MediaStream(tracks);
      localStreamRef.current = stream;
      setLocalStream(stream);
    };

    const syncRemoteTracks = () => {
      const remoteTracks = [];
      let hasActiveRemoteVideo = false;
      room.remoteParticipants?.forEach((participant) => {
        participant.audioTrackPublications?.forEach((pub) => {
          if (pub?.track?.mediaStreamTrack && pub.track.mediaStreamTrack.readyState !== 'ended') {
            try { pub.track.mediaStreamTrack.enabled = true; } catch (_) {}
            remoteTracks.push(pub.track.mediaStreamTrack);
          }
        });
        participant.videoTrackPublications?.forEach((pub) => {
          if (pub?.track?.mediaStreamTrack && pub.track.mediaStreamTrack.readyState !== 'ended') {
            try { pub.track.mediaStreamTrack.enabled = true; } catch (_) {}
            remoteTracks.push(pub.track.mediaStreamTrack);
            if (!pub.isMuted) {
              hasActiveRemoteVideo = true;
            }
          }
        });
      });

      if (hasActiveRemoteVideo) {
        setIsRemoteVideoMuted(false);
        callTypeRef.current = 'video';
        setCallType('video');
      }

      remoteStreamRef.current = new MediaStream(remoteTracks);
      setRemoteStream(new MediaStream(remoteTracks));
    };

    const markConnected = () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setConnectionFailed(false);
      setError('');
      stopCallSounds();
      setIsRinging(false);
      setNetworkStats((prev) => ({ ...prev, quality: 'excellent', transportMode: 'relay' }));
      if (callStateRef.current !== 'connected') {
        callStateRef.current = 'connected';
        setCallState('connected');
        callSounds.playConnectedSound();
      }
    };

    room.on(RoomEvent.ParticipantConnected, () => {
      markConnected();
      syncRemoteTracks();
    });
    room.on(RoomEvent.TrackSubscribed, () => {
      markConnected();
      syncRemoteTracks();
    });
    room.on(RoomEvent.TrackUnsubscribed, () => syncRemoteTracks());
    room.on(RoomEvent.TrackMuted, (pub, participant) => {
      if (participant !== room.localParticipant && pub?.kind === Track.Kind.Video) {
        setIsRemoteVideoMuted(true);
      }
      syncRemoteTracks();
    });
    room.on(RoomEvent.TrackUnmuted, (pub, participant) => {
      if (participant !== room.localParticipant && pub?.kind === Track.Kind.Video) {
        setIsRemoteVideoMuted(false);
        callTypeRef.current = 'video';
        setCallType('video');
      }
      syncRemoteTracks();
    });
    room.on(RoomEvent.LocalTrackPublished, () => syncLocalTracks());
    room.on(RoomEvent.LocalTrackUnpublished, () => syncLocalTracks());
    room.on(RoomEvent.DataReceived, (payloadBytes) => {
      try {
        const msg = JSON.parse(new TextDecoder().decode(payloadBytes));
        if (msg?.type === 'caption' && msg.text) {
          setRemoteCaption({
            text: msg.text,
            lang: msg.lang || 'auto',
            isFinal: msg.isFinal !== false,
            timestamp: Date.now(),
          });
        }
      } catch (_) {}
    });
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      if (participant === room.localParticipant) {
        const mapped =
          quality === ConnectionQuality.Excellent
            ? 'excellent'
            : quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost
            ? 'weak'
            : 'good';
        setNetworkStats((prev) => ({ ...prev, quality: mapped, transportMode: 'relay' }));
      }
    });
    room.on(RoomEvent.Reconnecting, () => {
      setNetworkStats((prev) => ({ ...prev, quality: 'reconnecting' }));
      setError('Unstable network — reconnecting via LiveKit Cloud...');
    });
    room.on(RoomEvent.Reconnected, () => {
      setConnectionFailed(false);
      setError('');
      setNetworkStats((prev) => ({ ...prev, quality: 'good', transportMode: 'relay' }));
      syncLocalTracks();
      syncRemoteTracks();
    });

    await room.connect(session.serverUrl, session.token);
    await room.localParticipant.setMicrophoneEnabled(true);
    if (type === 'video') {
      const lowData = lowDataModeRef.current;
      await room.localParticipant.setCameraEnabled(true, {
        facingMode: currentFacingModeRef.current,
        resolution: lowData
          ? { width: 640, height: 360, frameRate: 15 }
          : { width: 1280, height: 720, frameRate: 30 },
      });
    }

    syncLocalTracks();
    if (room.remoteParticipants.size > 0) {
      markConnected();
      syncRemoteTracks();
    }

    livekitRoomRef.current = room;
    callTypeRef.current = type;
    setCallType(type);
    return { room, roomName: session.roomName };
  }, [stopCallSounds]);

  const startCall = useCallback(async (type) => {
    log('Attempting to start call, current state:', callStateRef.current);
    if (callStateRef.current !== 'idle' || peerRef.current || meteredPeerRef.current || livekitRoomRef.current) return;
    if (typeof window !== 'undefined' && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
      setError('Camera and microphone require an HTTPS connection (or localhost).');
      return;
    }
    try {
      setError('');
      setIsMutedVideo(false);
      setIsRemoteVideoMuted(false);
      iceRestartInProgressRef.current = false;
      lastIceRestartAtRef.current = 0;
      lastIceRestartRequestAtRef.current = 0;
      isCallerRef.current = true;
      callStateRef.current = 'calling';
      setCallState('calling');
      setIsRinging(true);
      callSounds.startOutgoingRingback();

      callIdRef.current = `${currentUserId}-${Date.now()}`;
      callerIdRef.current = currentUserId;
      seenCandidatesRef.current.clear();
      handledEventsRef.current.clear();
      timeoutRef.current = window.setTimeout(() => closePeer(true), 60000);

      // 1. Primary: LiveKit Cloud SFU + Managed Global TURN Relay
      try {
        const lkRoomName = `giochat-call-${conversationId || 'direct'}-${callIdRef.current}`;
        const lkSession = await createLiveKitRoomSession(type, lkRoomName);
        if (lkSession) {
          log('LiveKit Cloud room connected, sending call-offer:', lkSession.roomName);
          sendSignalRef.current?.({
            callType: 'call-offer',
            callId: callIdRef.current,
            callerId: currentUserId,
            mediaType: type,
            ringing: true,
            transport: 'livekit',
            livekitRoom: lkSession.roomName,
          });
          return;
        }
      } catch (lkErr) {
        log('LiveKit Cloud unavailable, falling back to direct RTCPeerConnection + TURN:', lkErr?.message || lkErr);
      }

      // Use native RTCPeerConnection + TURN/STUN over our WebSocket/HTTP signaling by default across different Wi-Fi/mobile networks.
      // Metered SFU is only used when explicitly opted in via VITE_USE_METERED_SFU=true.
      const preferMeteredSfu = String(import.meta.env?.VITE_USE_METERED_SFU || '').toLowerCase() === 'true';
      if (preferMeteredSfu) {
        const metered = await createMeteredPeerSession(type, `call-${callIdRef.current}`);
        if (metered) {
          log('MeteredPeer joined channel, sending call-offer:', metered.channel);
          sendSignalRef.current?.({
            callType: 'call-offer',
            callId: callIdRef.current,
            callerId: currentUserId,
            mediaType: type,
            ringing: true,
            transport: 'metered-realtime',
            meteredChannel: metered.channel,
          });
          return;
        }
      }

      const peer = await createPeer(type, null);
      log('RTCPeerConnection created, generating cross-network SDP offer');
      const offer = await peer.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await peer.setLocalDescription(offer);
      await waitForInitialIceGathering(peer, 800);
      log('Local description set with initial STUN/TURN candidates, sending call-offer');
      sendSignalRef.current?.({
        callType: 'call-offer',
        callId: callIdRef.current,
        callerId: currentUserId,
        mediaType: type,
        ringing: true,
        offer: peer.localDescription || offer,
      });
    } catch (err) {
      console.error('Failed to start call:', err);
      stopCallSounds();
      setError(t('callError'));
      closePeer(false);
    }
  }, [closePeer, conversationId, createLiveKitRoomSession, createMeteredPeerSession, createPeer, stopCallSounds, t, currentUserId]);

  const acceptCall = useCallback(async (customOffer) => {
    // If customOffer is a DOM event or missing offer, fallback to pendingOfferRef.current
    const offerSignal = (customOffer && (customOffer.offer || customOffer.meteredChannel || customOffer.livekitRoom))
      ? customOffer
      : pendingOfferRef.current;
    if (!offerSignal || (!offerSignal.offer && !offerSignal.meteredChannel && !offerSignal.livekitRoom)) {
      log('Cannot accept call: no valid offer signal available', offerSignal);
      return;
    }
    if (acceptingCallIdRef.current === offerSignal.callId) {
      log('Ignoring duplicate acceptCall for active offer ID', offerSignal.callId);
      return;
    }
    if ((peerRef.current || meteredPeerRef.current || livekitRoomRef.current) && callIdRef.current === offerSignal.callId) {
      log('Peer connection already established for offer ID', offerSignal.callId);
      return;
    }
    if (typeof window !== 'undefined' && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
      setError('Camera and microphone require an HTTPS connection (or localhost).');
      return;
    }
    acceptingCallIdRef.current = offerSignal.callId;
    try {
      log('Accepting call with offer ID', offerSignal.callId);
      isCallerRef.current = false;
      stopCallSounds();
      setIsRinging(false);
      callStateRef.current = 'connecting';
      setCallState('connecting');
      setError('');
      setIsMutedVideo(false);
      setIsRemoteVideoMuted(false);
      iceRestartInProgressRef.current = false;
      lastIceRestartAtRef.current = 0;
      lastIceRestartRequestAtRef.current = 0;

      callIdRef.current = offerSignal.callId;
      callerIdRef.current = offerSignal.callerId || offerSignal.senderId;

      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }

      // Notify caller immediately that call was picked up
      sendSignalRef.current?.({
        callType: 'call-received',
        callId: offerSignal.callId,
      });

      if (offerSignal.transport === 'livekit' && offerSignal.livekitRoom) {
        await createLiveKitRoomSession(offerSignal.mediaType || 'voice', offerSignal.livekitRoom);
        sendSignalRef.current?.({
          callType: 'call-answer',
          callId: callIdRef.current,
          callerId: callerIdRef.current,
          transport: 'livekit',
          livekitRoom: offerSignal.livekitRoom,
        });
        pendingOfferRef.current = null;
        return;
      }

      if (offerSignal.transport === 'metered-realtime' && offerSignal.meteredChannel) {
        await createMeteredPeerSession(offerSignal.mediaType, offerSignal.meteredChannel);
        sendSignalRef.current?.({
          callType: 'call-answer',
          callId: callIdRef.current,
          callerId: callerIdRef.current,
          transport: 'metered-realtime',
        });
        pendingOfferRef.current = null;
        return;
      }

      const peer = await createPeer(offerSignal.mediaType, offerSignal.offer);

      // Flush candidates queued in IncomingCallPopup + pendingIceCandidatesRef + global buffer
      const globalBuffered = typeof window !== 'undefined' && window.__giochatCallSignalBuffer
        ? (window.__giochatCallSignalBuffer.get(offerSignal.callId) || [])
            .filter((s) => s.callType === 'ice-candidate' && s.candidate)
            .map((s) => s.candidate)
        : [];

      const allRawCandidates = [
        ...(offerSignal.pendingIceCandidates || []),
        ...globalBuffered,
      ];
      for (const rawCandidate of allRawCandidates) {
        await addIceCandidateSafe(peer, rawCandidate);
      }
      await flushPendingIceCandidates(peer);

      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await waitForInitialIceGathering(peer, 800);

      sendSignalRef.current?.({
        callType: 'call-answer',
        callId: callIdRef.current,
        callerId: callerIdRef.current,
        answer: peer.localDescription || answer,
      });

      pendingOfferRef.current = null;
    } catch (err) {
      console.error('Failed to accept call:', err);
      stopCallSounds();
      setError(t('acceptCallError'));
      closePeer(false);
    }
  }, [addIceCandidateSafe, closePeer, createLiveKitRoomSession, createMeteredPeerSession, createPeer, flushPendingIceCandidates, stopCallSounds, t]);

  const toggleMuteAudio = useCallback(() => {
    if (livekitRoomRef.current) {
      const nextEnabled = isMutedAudio;
      setIsMutedAudio(!nextEnabled);
      livekitRoomRef.current.localParticipant?.setMicrophoneEnabled?.(nextEnabled).catch(() => {});
      localStreamRef.current?.getAudioTracks?.().forEach((tr) => {
        tr.enabled = nextEnabled;
      });
      return;
    }
    if (localStreamRef.current) {
      const audioTracks = localStreamRef.current.getAudioTracks();
      if (audioTracks.length > 0) {
        const nextEnabled = !audioTracks[0].enabled;
        audioTracks.forEach((track) => {
          track.enabled = nextEnabled;
        });
        setIsMutedAudio(!nextEnabled);
        log('Audio mute toggle, now muted:', !nextEnabled);
      }
    }
  }, [isMutedAudio]);

  const toggleMuteVideo = useCallback(async () => {
    if (livekitRoomRef.current) {
      const room = livekitRoomRef.current;
      const hasLiveCam = Boolean(
        localStreamRef.current?.getVideoTracks?.().some((tr) => tr.enabled && tr.readyState === 'live') &&
        !isMutedVideo
      );
      const nextEnabled = !hasLiveCam;
      try {
        await room.localParticipant.setCameraEnabled(nextEnabled, {
          facingMode: currentFacingModeRef.current,
        });
        const tracks = [];
        room.localParticipant?.audioTrackPublications?.forEach((pub) => {
          if (pub?.track?.mediaStreamTrack) tracks.push(pub.track.mediaStreamTrack);
        });
        room.localParticipant?.videoTrackPublications?.forEach((pub) => {
          if (pub?.track?.mediaStreamTrack) tracks.push(pub.track.mediaStreamTrack);
        });
        localStreamRef.current = new MediaStream(tracks);
        setLocalStream(new MediaStream(tracks));
        if (nextEnabled) {
          callTypeRef.current = 'video';
          setCallType('video');
          setAutoVoiceProtected(false);
        }
        setIsMutedVideo(!nextEnabled);
        sendSignalRef.current?.({
          callType: 'media-toggle',
          callId: callIdRef.current || pendingOfferRef.current?.callId,
          mediaType: nextEnabled ? 'video' : 'voice',
          videoEnabled: nextEnabled,
        });
      } catch (lkCamErr) {
        log('LiveKit camera toggle error:', lkCamErr);
      }
      return;
    }

    if (!localStreamRef.current) return;

    const videoTracks = localStreamRef.current.getVideoTracks();

    // 1. In audio mode or if no local video track exists yet: acquire camera track & upgrade to video
    if (videoTracks.length === 0) {
      log('No video track in local stream, acquiring camera track to enable video...');
      const { track: newTrack } = await getVideoTrackOnly(currentFacingModeRef.current);
      if (!newTrack) {
        log('Failed to acquire video track');
        return;
      }
      newTrack.enabled = true;
      localStreamRef.current.addTrack(newTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      setCallType('video');
      setIsMutedVideo(false);

      if (meteredPeerRef.current) {
        try {
          meteredPeerRef.current.addStream(localStreamRef.current, { role: 'camera', label: 'front cam' });
        } catch (mErr) {
          log('MeteredPeer addStream upgrade error:', mErr);
        }
      } else if (peerRef.current) {
        const transceivers = peerRef.current.getTransceivers ? peerRef.current.getTransceivers() : [];
        let videoTransceiver = transceivers.find(
          (tr) => tr.receiver?.track?.kind === 'video' || tr.sender?.track?.kind === 'video'
        );
        const senders = peerRef.current.getSenders ? peerRef.current.getSenders() : [];
        let videoSender = videoTransceiver?.sender || senders.find((s) => s.track && s.track.kind === 'video') || senders.find((s) => !s.track);

        let needsRenegotiation = false;
        if (videoSender && typeof videoSender.replaceTrack === 'function') {
          await videoSender.replaceTrack(newTrack);
          if (
            videoTransceiver &&
            (videoTransceiver.direction !== 'sendrecv' ||
              (videoTransceiver.currentDirection &&
                videoTransceiver.currentDirection !== 'sendrecv' &&
                videoTransceiver.currentDirection !== 'sendonly'))
          ) {
            try {
              videoTransceiver.direction = 'sendrecv';
              needsRenegotiation = true;
            } catch (_) {}
          }
          log('Replaced track on existing video sender');
        } else if (typeof peerRef.current.addTrack === 'function') {
          peerRef.current.addTrack(newTrack, localStreamRef.current);
          needsRenegotiation = true;
          log('Added video track to peer connection');
        }

        if (needsRenegotiation && callIdRef.current) {
          try {
            const offer = await peerRef.current.createOffer();
            await peerRef.current.setLocalDescription(offer);
            sendSignalRef.current?.({
              callType: 'call-offer',
              callId: callIdRef.current,
              callerId: callerIdRef.current || currentUserId,
              mediaType: 'video',
              renegotiate: true,
              offer,
            });
          } catch (renegErr) {
            log('Video upgrade renegotiation failed:', renegErr);
          }
        }
      }

      sendSignalRef.current?.({
        callType: 'media-toggle',
        callId: callIdRef.current || pendingOfferRef.current?.callId,
        mediaType: 'video',
        videoEnabled: true,
      });
      return;
    }

    // 2. Video track exists: toggle mute / pause camera
    const nextEnabled = !videoTracks[0].enabled;
    videoTracks.forEach((track) => {
      track.enabled = nextEnabled;
    });
    setIsMutedVideo(!nextEnabled);
    if (nextEnabled) {
      setAutoVoiceProtected(false);
    }
    log('Video mute toggle, now muted:', !nextEnabled);

    sendSignalRef.current?.({
      callType: 'media-toggle',
      callId: callIdRef.current || pendingOfferRef.current?.callId,
      mediaType: nextEnabled ? 'video' : 'voice',
      videoEnabled: nextEnabled,
    });
  }, [getVideoTrackOnly, isMutedVideo]);

  const switchCamera = useCallback(async () => {
    if (livekitRoomRef.current) {
      try {
        const nextFacing = currentFacingModeRef.current === 'user' ? 'environment' : 'user';
        const room = livekitRoomRef.current;
        const videoPub = Array.from(room.localParticipant?.videoTrackPublications?.values?.() || [])[0];
        if (videoPub?.track?.restartTrack) {
          await videoPub.track.restartTrack({ facingMode: nextFacing });
        } else {
          await room.localParticipant.setCameraEnabled(true, { facingMode: nextFacing });
        }
        currentFacingModeRef.current = nextFacing;
        setFacingMode(nextFacing);
        const tracks = [];
        room.localParticipant?.audioTrackPublications?.forEach((pub) => {
          if (pub?.track?.mediaStreamTrack) tracks.push(pub.track.mediaStreamTrack);
        });
        room.localParticipant?.videoTrackPublications?.forEach((pub) => {
          if (pub?.track?.mediaStreamTrack) tracks.push(pub.track.mediaStreamTrack);
        });
        localStreamRef.current = new MediaStream(tracks);
        setLocalStream(new MediaStream(tracks));
        setError('');
      } catch (err) {
        log('LiveKit switch camera error:', err);
        setError('Could not switch camera. Check camera permissions and try again.');
      }
      return;
    }

    if ((!peerRef.current && !meteredPeerRef.current) || !localStreamRef.current) return;
    let acquiredTrack = null;
    try {
      const nextFacing = currentFacingModeRef.current === 'user' ? 'environment' : 'user';
      const oldVideoTracks = localStreamRef.current.getVideoTracks();
      const currentDeviceId = oldVideoTracks[0]?.getSettings?.().deviceId;

      // Acquire and replace the camera before stopping the old track so a failed
      // mobile camera change leaves the current video running.
      const { track: newVideoTrack } = await getVideoTrackOnly(nextFacing, currentDeviceId);
      if (!newVideoTrack) {
        log('Could not obtain new camera track for facingMode', nextFacing);
        setError('Could not switch camera. Check camera permissions and try again.');
        return;
      }
      acquiredTrack = newVideoTrack;
      newVideoTrack.enabled = !isMutedVideo;
      localStreamRef.current.addTrack(newVideoTrack);

      if (meteredPeerRef.current && oldVideoTracks[0]) {
        await meteredPeerRef.current.replaceTrack(oldVideoTracks[0], newVideoTrack);
      } else if (peerRef.current) {
        const senders = peerRef.current.getSenders ? peerRef.current.getSenders() : [];
        let videoSender = senders.find((s) => s.track && s.track.kind === 'video');
        if (!videoSender) {
          videoSender = senders.find((s) => !s.track);
        }
        if (videoSender && typeof videoSender.replaceTrack === 'function') {
          await videoSender.replaceTrack(newVideoTrack);
          log('Switched camera sender track to', nextFacing);
        } else if (typeof peerRef.current.addTrack === 'function') {
          peerRef.current.addTrack(newVideoTrack, localStreamRef.current);
        }
      }

      oldVideoTracks.forEach((track) => {
        localStreamRef.current.removeTrack(track);
        track.stop();
      });
      currentFacingModeRef.current = nextFacing;
      setFacingMode(nextFacing);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      acquiredTrack = null;
      setError('');
      log('Successfully switched camera to', nextFacing);
    } catch (err) {
      console.warn('Switch camera error:', err);
      if (acquiredTrack) {
        localStreamRef.current?.removeTrack(acquiredTrack);
        acquiredTrack.stop();
      }
      setError('Could not switch camera. Check camera permissions and try again.');
    }
  }, [isMutedVideo, getVideoTrackOnly]);

  const processIncomingSignal = useCallback(
    (signal) => {
      if (!signal || !conversationId) return;
      if (signal.signalSeq != null) {
        const seqNum = Number(signal.signalSeq);
        if (!Number.isNaN(seqNum) && seqNum > lastPolledSignalSeqRef.current) {
          lastPolledSignalSeqRef.current = seqNum;
        }
      }
      if (String(signal.senderId) === String(currentUserId)) return;
      if (signal.conversationId != null && String(signal.conversationId) !== String(conversationId)) return;

      if (signal.callType === 'call-offer') {
        // Handle seamless ICE restart / media renegotiation on an active call
        if (signal.renegotiate && peerRef.current && callIdRef.current === signal.callId && signal.offer) {
          const renegKey = `reneg-offer-${signal.callId}-${signal.offer.sdp?.length || 0}-${signal.offer.sdp?.slice(-24) || ''}`;
          if (handledEventsRef.current.has(renegKey)) return;
          handledEventsRef.current.add(renegKey);

          if (signal.forceRelay && typeof peerRef.current.setConfiguration === 'function') {
            try {
              const activeServers = hasTurnServer(iceServersRef.current)
                ? iceServersRef.current
                : mergeIceServers(iceServersRef.current, DEFAULT_FALLBACK_TURN_SERVERS);
              peerRef.current.setConfiguration({
                iceServers: activeServers,
                iceTransportPolicy: 'relay',
                iceCandidatePoolSize: 10,
                bundlePolicy: 'max-bundle',
                rtcpMuxPolicy: 'require',
              });
            } catch (_) {}
          }

          peerRef.current.setRemoteDescription(new RTCSessionDescription(signal.offer))
            .then(async () => {
              await flushPendingIceCandidates(peerRef.current);
              const answer = await peerRef.current.createAnswer();
              await peerRef.current.setLocalDescription(answer);
              await waitForInitialIceGathering(peerRef.current, 650);
              sendSignalRef.current?.({
                callType: 'call-answer',
                callId: callIdRef.current,
                callerId: callerIdRef.current || signal.callerId || signal.senderId,
                renegotiate: true,
                answer: peerRef.current.localDescription || answer,
              });
            })
            .catch((err) => log('Renegotiation answer failed:', err));
          return;
        }

        const offerKey = `offer-${signal.callId}`;
        if (handledEventsRef.current.has(offerKey) || callIdRef.current === signal.callId) return;
        handledEventsRef.current.add(offerKey);

        callIdRef.current = signal.callId;
        callerIdRef.current = signal.callerId || signal.senderId;
        pendingOfferRef.current = signal;
        callTypeRef.current = signal.mediaType;
        setCallType(signal.mediaType);

        if (autoAccept && !autoAcceptExecutedRef.current) {
          autoAcceptExecutedRef.current = true;
          log('Auto-accepting incoming call from signal');
          stopCallSounds();
          acceptCall(signal);
        } else if (callStateRef.current === 'idle') {
          callStateRef.current = 'incoming';
          setCallState('incoming');
          setIsRinging(true);
          callSounds.startIncomingRingtone();
          log('Received call offer, set to incoming');
        }
      } else if (signal.callType === 'call-received' && signal.callId === callIdRef.current) {
        log('Remote side received call');
      } else if (signal.callType === 'call-ice-restart-request' &&
        signal.callId === callIdRef.current && isCallerRef.current) {
        log('Remote side requested ICE restart after a network change');
        triggerRealIceRestart(Boolean(signal.forceRelay));
      } else if (signal.callType === 'call-answer' && (peerRef.current || meteredPeerRef.current || livekitRoomRef.current)) {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        const ansKey = `answer-${signal.callId}-${signal.renegotiate ? `${signal.answer?.sdp?.length || 0}-${signal.answer?.sdp?.slice(-32)}` : 'initial'}`;
        if (handledEventsRef.current.has(ansKey)) return;
        handledEventsRef.current.add(ansKey);

        log('Received call-answer signal');
        stopCallSounds();
        setIsRinging(false);
        if (timeoutRef.current) {
          window.clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }

        if (signal.transport === 'livekit' || (!signal.answer && livekitRoomRef.current)) {
          if (callStateRef.current !== 'connected') {
            callStateRef.current = 'connecting';
            setCallState('connecting');
          }
          return;
        }

        if (signal.transport === 'metered-realtime' || (!signal.answer && meteredPeerRef.current)) {
          if (callStateRef.current !== 'connected') {
            callStateRef.current = 'connecting';
            setCallState('connecting');
          }
          return;
        }

        const alreadyConnected =
          peerRef.current.iceConnectionState === 'connected' ||
          peerRef.current.iceConnectionState === 'completed' ||
          peerRef.current.connectionState === 'connected';
        if (!signal.renegotiate && !alreadyConnected) {
          callStateRef.current = 'connecting';
          setCallState('connecting');
        }

        peerRef.current.setRemoteDescription(new RTCSessionDescription(signal.answer))
          .then(async () => {
            const globalBuffered = typeof window !== 'undefined' && window.__giochatCallSignalBuffer
              ? (window.__giochatCallSignalBuffer.get(callIdRef.current) || [])
                  .filter((s) => s.callType === 'ice-candidate' && s.candidate)
                  .map((s) => s.candidate)
              : [];
            for (const rawCand of globalBuffered) {
              await addIceCandidateSafe(peerRef.current, rawCand);
            }
            await flushPendingIceCandidates(peerRef.current);
            if (signal.renegotiate) {
              iceRestartInProgressRef.current = false;
              if (iceRestartAnswerTimeoutRef.current) {
                window.clearTimeout(iceRestartAnswerTimeoutRef.current);
                iceRestartAnswerTimeoutRef.current = null;
              }
            }
            setIsRinging(false);
            stopCallSounds();
            if (!signal.renegotiate) callSounds.playConnectedSound();
            log('Call answered, remote description set successfully');
          })
          .catch((err) => {
            log('Failed to set remote description on answer:', err);
            setError(t('connectionError'));
          });
      } else if (signal.callType === 'ice-candidate') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        if (signal.candidate && signal.candidate.candidate) {
          if (meteredPeerRef.current || livekitRoomRef.current) {
            return;
          }
          if (peerRef.current) {
            addIceCandidateSafe(peerRef.current, signal.candidate);
          } else {
            try {
              const candidate = new RTCIceCandidate(signal.candidate);
              const key = getIceCandidateKey(candidate);
              const isQueued = pendingIceCandidatesRef.current.some(
                (pendingCandidate) => getIceCandidateKey(pendingCandidate) === key
              );
              if (!seenCandidatesRef.current.has(key) && !isQueued) {
                pendingIceCandidatesRef.current.push(candidate);
              }
            } catch (err) {
              log('Ignoring invalid ICE candidate:', err?.name || err);
            }
          }
          log('Received ICE candidate from remote');
        }
      } else if (signal.callType === 'call-caption') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        if (signal.text) {
          setRemoteCaption({
            text: signal.text,
            lang: signal.lang || 'auto',
            isFinal: signal.isFinal !== false,
            timestamp: Date.now(),
          });
        }
      } else if (signal.callType === 'media-toggle') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        log('Received media-toggle signal:', signal);
        if (typeof signal.videoEnabled === 'boolean') {
          setIsRemoteVideoMuted(!signal.videoEnabled);
        }
        if (signal.videoEnabled) {
          callTypeRef.current = 'video';
          setCallType('video');
        }
      } else if (signal.callType === 'call-end') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        log('Remote ended or cancelled call, tearing down local call');
        stopCallSounds();
        callSounds.playEndedSound();
        closePeer(false);
      }
    },
    [acceptCall, addIceCandidateSafe, autoAccept, closePeer, conversationId, currentUserId, flushPendingIceCandidates, stopCallSounds, t, triggerRealIceRestart]
  );

  // Handle incoming signals passed via Chat's room WebSocket
  useEffect(() => {
    if (onSignal) {
      processIncomingSignal(onSignal);
    }
  }, [onSignal, processIncomingSignal]);

  // Also subscribe to global root call signals so ZERO ICE candidates or answers drop during route switches
  useEffect(() => {
    const onGlobalCallSignal = (event) => {
      if (event?.detail) {
        processIncomingSignal(event.detail);
      }
    };
    window.addEventListener('giochat-call-signal', onGlobalCallSignal);
    return () => window.removeEventListener('giochat-call-signal', onGlobalCallSignal);
  }, [processIncomingSignal]);

  // Cross-network HTTP signal catch-up during active call setup or Wi-Fi reconnection
  // Guarantees zero missed SDP offers, SDP answers, or TURN ICE candidates even if a carrier proxy briefly drops WebSockets
  useEffect(() => {
    if (!conversationId) return undefined;
    const needsHandshakeCatchup =
      !socketConnected ||
      callState === 'calling' ||
      callState === 'incoming' ||
      callState === 'connecting' ||
      Boolean(error);
    if (!needsHandshakeCatchup) return undefined;

    let cancelled = false;
    let inFlight = false;

    const pollSignals = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const params = {
          conversationId,
          sinceSeq: lastPolledSignalSeqRef.current || 0,
        };
        if (callIdRef.current) {
          params.callId = callIdRef.current;
        }
        const res = await api.get('/api/calls/signals', { params, timeout: 5000 }).catch(() =>
          api.get('/calls/signals', { params, timeout: 5000 })
        );
        const latestSeq = Number(res?.data?.latestSeq || 0);
        if (!Number.isNaN(latestSeq) && latestSeq > lastPolledSignalSeqRef.current) {
          lastPolledSignalSeqRef.current = latestSeq;
        }
        const list = res?.data?.signals;
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          list.forEach((sig) => processIncomingSignal(sig));
        }
      } catch (_) {
        // Ignore transient network errors while switching Wi-Fi/mobile interface
      } finally {
        inFlight = false;
      }
    };

    const pollIntervalMs = callState === 'idle' ? 2500 : 1800;
    pollSignals();
    const intervalId = window.setInterval(pollSignals, pollIntervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [conversationId, callState, error, socketConnected, processIncomingSignal]);

  // Initial auto-accept check if offer was preloaded in navigation state
  useEffect(() => {
    if ((initialOffer?.offer || initialOffer?.meteredChannel || initialOffer?.livekitRoom) && autoAccept && !autoAcceptExecutedRef.current) {
      autoAcceptExecutedRef.current = true;
      callIdRef.current = initialOffer.callId;
      callerIdRef.current = initialOffer.callerId || initialOffer.senderId;
      pendingOfferRef.current = initialOffer;
      callTypeRef.current = initialOffer.mediaType || 'voice';
      setCallType(initialOffer.mediaType || 'voice');
      stopCallSounds();
      acceptCall(initialOffer);
      return;
    }
    if (autoAccept && pendingOfferRef.current && !autoAcceptExecutedRef.current) {
      autoAcceptExecutedRef.current = true;
      log('Auto-accepting preloaded offer');
      stopCallSounds();
      acceptCall(pendingOfferRef.current);
    }
  }, [autoAccept, acceptCall, stopCallSounds, initialOffer]);

  // Ringing timeout for unanswered incoming calls
  useEffect(() => {
    if (callState !== 'incoming') return undefined;
    const timeoutId = window.setTimeout(() => closePeer(true), 60000);
    return () => window.clearTimeout(timeoutId);
  }, [callState, closePeer]);

  // Teardown cleanup on real unmount / navigation (safe against React StrictMode simulated remount)
  useEffect(() => {
    isMountedRef.current = true;
    if (unmountEndTimerRef.current) {
      window.clearTimeout(unmountEndTimerRef.current);
      unmountEndTimerRef.current = null;
    }
    return () => {
      isMountedRef.current = false;
      stopCallSounds();
      const activeCallId = callIdRef.current || pendingOfferRef.current?.callId;
      const hadActiveCall = callStateRef.current !== 'idle' && Boolean(activeCallId);
      const savedCallerId = callerIdRef.current || pendingOfferRef.current?.callerId || currentUserIdRef.current;
      const savedMediaType = callTypeRef.current || pendingOfferRef.current?.mediaType || 'voice';
      const savedStatus = callStateRef.current === 'connected' ? 'completed' : 'missed';

      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      if (iceRestartTimerRef.current) window.clearTimeout(iceRestartTimerRef.current);
      if (iceRestartAnswerTimeoutRef.current) window.clearTimeout(iceRestartAnswerTimeoutRef.current);
      autoAcceptExecutedRef.current = false;
      acceptingCallIdRef.current = null;

      unmountEndTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) return;
        if (hadActiveCall) {
          sendSignalRef.current?.({
            callType: 'call-end',
            callId: activeCallId,
            callerId: savedCallerId,
            mediaType: savedMediaType,
            status: savedStatus,
          });
        }
        try { livekitRoomRef.current?.disconnect?.(); } catch (_) {}
        livekitRoomRef.current = null;
        try { meteredPeerRef.current?.close?.(); } catch (_) {}
        meteredPeerRef.current = null;
        peerRef.current?.close();
        peerRef.current = null;
        localStreamRef.current?.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }, 60);
    };
  }, [stopCallSounds]);

  const toggleLowDataMode = useCallback(() => {
    setLowDataMode((prev) => {
      const next = !prev;
      lowDataModeRef.current = next;
      try {
        localStorage.setItem('gio_low_data_mode', String(next));
      } catch (_) {}
      if (peerRef.current) {
        applyPeerEncodingProfile(peerRef.current, next);
      }
      if (dataChannelRef.current?.readyState === 'open') {
        try {
          dataChannelRef.current.send(JSON.stringify({ type: 'low-data-notice', enabled: next }));
        } catch (_) {}
      }
      return next;
    });
  }, []);

  const retryReconnect = useCallback(() => {
    setConnectionFailed(false);
    reconnectAttemptsRef.current = 0;
    setError('Reconnecting call via TURN relay...');
    requestIceRestart(true);
  }, [requestIceRestart]);

  const sendLiveCaption = useCallback((text, lang = 'en', isFinal = true) => {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean || !callIdRef.current) return;
    if (livekitRoomRef.current?.localParticipant?.publishData) {
      try {
        const bytes = new TextEncoder().encode(
          JSON.stringify({ type: 'caption', text: clean, lang, isFinal })
        );
        livekitRoomRef.current.localParticipant.publishData(bytes, { reliable: true }).catch(() => {});
        return;
      } catch (_) {}
    }
    if (dataChannelRef.current?.readyState === 'open') {
      try {
        dataChannelRef.current.send(
          JSON.stringify({ type: 'caption', text: clean, lang, isFinal })
        );
        return;
      } catch (_) {}
    }
    sendSignalRef.current?.({
      callType: 'call-caption',
      callId: callIdRef.current,
      text: clean,
      lang,
      isFinal,
    });
  }, []);

  // Real-time WebRTC Connection Quality Monitor & Adaptive Low-Internet Video Scaling
  useEffect(() => {
    if (callState !== 'connected' || !peerRef.current || typeof peerRef.current.getStats !== 'function') {
      prevStatsSnapshotRef.current = { packetsLost: 0, packetsReceived: 0 };
      weakPacketStreakRef.current = 0;
      return undefined;
    }

    let cancelled = false;
    const sampleStats = async () => {
      const peer = peerRef.current;
      if (cancelled || !peer) return;
      if (peer.iceConnectionState === 'disconnected' || peer.iceConnectionState === 'failed') {
        setNetworkStats((prev) => ({ ...prev, quality: 'reconnecting' }));
        return;
      }

      try {
        const stats = await peer.getStats();
        let rttMs = null;
        let activeLocalCandidateId = null;
        let activeRemoteCandidateId = null;
        let totalLost = 0;
        let totalReceived = 0;
        const candidateTypes = new Map();

        stats.forEach((report) => {
          if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
            candidateTypes.set(report.id, report.candidateType);
          } else if (report.type === 'candidate-pair' && (report.selected || report.state === 'succeeded')) {
            if (typeof report.currentRoundTripTime === 'number') {
              rttMs = Math.round(report.currentRoundTripTime * 1000);
            }
            activeLocalCandidateId = report.localCandidateId;
            activeRemoteCandidateId = report.remoteCandidateId;
          } else if (report.type === 'inbound-rtp' && !report.isRemote) {
            totalLost += Number(report.packetsLost || 0);
            totalReceived += Number(report.packetsReceived || 0);
          }
        });

        const prevSnap = prevStatsSnapshotRef.current;
        const deltaLost = Math.max(0, totalLost - prevSnap.packetsLost);
        const deltaRecv = Math.max(0, totalReceived - prevSnap.packetsReceived);
        prevStatsSnapshotRef.current = { packetsLost: totalLost, packetsReceived: totalReceived };

        const totalDelta = deltaLost + deltaRecv;
        const packetLossPct = totalDelta > 10 ? Math.round((deltaLost / totalDelta) * 100) : 0;

        const localType = candidateTypes.get(activeLocalCandidateId);
        const remoteType = candidateTypes.get(activeRemoteCandidateId);
        const transportMode =
          localType === 'relay' || remoteType === 'relay'
            ? 'relay'
            : localType || remoteType
            ? 'p2p'
            : 'auto';

        let quality = 'excellent';
        if ((rttMs !== null && rttMs >= 420) || packetLossPct >= 7) {
          quality = 'weak';
        } else if ((rttMs !== null && rttMs >= 200) || packetLossPct >= 2) {
          quality = 'good';
        }

        if (!cancelled) {
          setNetworkStats({ quality, rttMs, packetLossPct, transportMode });
        }

        // Automatically throttle video bitrate when connection is weak; restore when strong (unless Low-Data Mode is locked on)
        if (quality === 'weak' || lowDataModeRef.current) {
          applyPeerEncodingProfile(peer, true);
        } else {
          applyPeerEncodingProfile(peer, false);
        }

        // Severe packet-loss protection: prioritize continuous voice over freezing video
        if (packetLossPct >= 18 || (rttMs !== null && rttMs >= 850)) {
          weakPacketStreakRef.current += 1;
          const vTracks = localStreamRef.current?.getVideoTracks?.() || [];
          const hasLiveLocalVideo = vTracks.some((tr) => tr.enabled && tr.readyState === 'live');
          if (weakPacketStreakRef.current >= 3 && hasLiveLocalVideo) {
            vTracks.forEach((tr) => {
              tr.enabled = false;
            });
            setIsMutedVideo(true);
            setAutoVoiceProtected(true);
            sendSignalRef.current?.({
              callType: 'media-toggle',
              callId: callIdRef.current,
              mediaType: 'voice',
              videoEnabled: false,
            });
          }
        } else {
          weakPacketStreakRef.current = 0;
        }
      } catch (_) {}
    };

    const intervalId = window.setInterval(sampleStats, 2500);
    sampleStats();
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [callState]);

  const callStatus = connectionFailed
    ? 'failed'
    : callState === 'connected' && networkStats.quality === 'reconnecting'
    ? 'reconnecting'
    : callState === 'connected'
    ? 'connected'
    : callState === 'connecting'
    ? 'connecting'
    : callState === 'calling' || callState === 'incoming'
    ? 'ringing'
    : 'idle';

  return {
    callState,
    callStatus,
    callType,
    isRinging,
    localStream,
    remoteStream,
    error,
    isMutedAudio,
    isMutedVideo,
    isRemoteVideoMuted,
    lowDataMode,
    networkStats,
    connectionFailed,
    autoVoiceProtected,
    remoteCaption,
    startCall,
    acceptCall: () => acceptCall(),
    endCall: () => closePeer(true),
    rejectCall: () => closePeer(true),
    toggleMuteAudio,
    toggleMuteVideo,
    toggleLowDataMode,
    retryReconnect,
    sendLiveCaption,
    switchCamera,
    facingMode,
  };
}
