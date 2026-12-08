import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api/axios';
import { useLanguage } from '../contexts/LanguageContext';
import { callSounds } from '../utils/callSounds';

// Debug flag – set to true to enable verbose logging
const DEBUG = true;

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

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

let cachedIceServersPromise = null;
let cachedIceServersTimestamp = 0;

async function fetchIceServersConfig() {
  const now = Date.now();
  // Refresh dynamic ephemeral TURN credentials every 10 minutes
  if (cachedIceServersPromise && now - cachedIceServersTimestamp < 600000) {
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

    // 2. Fetch backend dynamic ICE/TURN servers (Cloudflare / Metered / Coturn HMAC / Metered OpenRelay fallback)
    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('ICE config timeout')), 5000)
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
        const hasTurn = mergedServers.some((server) =>
          (Array.isArray(server.urls) ? server.urls : [server.urls])
            .some((url) => /^turns?:/i.test(String(url)))
        );
        if (!hasTurn) {
          cachedIceServersPromise = null;
          console.warn('[WebRTCCall] No TURN relay is configured. Calls may fail across restrictive or different networks.');
        }
        return mergedServers;
      }
    } catch (err) {
      cachedIceServersPromise = null;
      if (DEBUG) console.warn('[WebRTCCall] Using fallback STUN servers:', err?.message || err);
    }

    const hasFallbackTurn = servers.some((server) =>
      (Array.isArray(server.urls) ? server.urls : [server.urls])
        .some((url) => /^turns?:/i.test(String(url)))
    );
    if (!hasFallbackTurn) {
      cachedIceServersPromise = null;
      console.warn('[WebRTCCall] TURN credentials are unavailable. Calls may fail across restrictive or different networks.');
    }
    return servers;
  })();

  return cachedIceServersPromise;
}

export function useWebRTCCall({ conversationId, currentUserId, sendSignal, onSignal, autoAccept = false, initialOffer = null }) {
  const { t } = useLanguage();
  const peerRef = useRef(null);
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

  const callStateRef = useRef(callState);
  const callTypeRef = useRef(callType);
  const sendSignalRef = useRef(sendSignal);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    callTypeRef.current = callType;
  }, [callType]);

  useEffect(() => {
    sendSignalRef.current = sendSignal;
  }, [sendSignal]);

  // Pre-warm dynamic ICE/TURN servers on mount so starting/answering calls is instantaneous
  useEffect(() => {
    fetchIceServersConfig().catch(() => {});
  }, []);

  const log = (...args) => {
    if (DEBUG) console.log('[WebRTCCall]', ...args);
  };

  const stopCallSounds = useCallback(() => {
    callSounds.stop();
  }, []);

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
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
            frameRate: { ideal: 30, max: 30 },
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
          return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: true,
          });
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

  const triggerRealIceRestart = useCallback(async () => {
    const peer = peerRef.current;
    if (!peer || !callIdRef.current) return;
    if (!isCallerRef.current) return; // Caller initiates ICE restart to prevent offer glare
    if (iceRestartInProgressRef.current || peer.signalingState !== 'stable') return;
    if (Date.now() - lastIceRestartAtRef.current < 4000) return;

    iceRestartInProgressRef.current = true;
    lastIceRestartAtRef.current = Date.now();
    try {
      log('Performing real ICE restart offer across networks');
      const offer = await peer.createOffer({ iceRestart: true });
      await peer.setLocalDescription(offer);
      sendSignalRef.current?.({
        callType: 'call-offer',
        callId: callIdRef.current,
        callerId: callerIdRef.current || currentUserId,
        mediaType: callTypeRef.current || 'voice',
        renegotiate: true,
        offer,
      });
      if (iceRestartAnswerTimeoutRef.current) {
        window.clearTimeout(iceRestartAnswerTimeoutRef.current);
      }
      iceRestartAnswerTimeoutRef.current = window.setTimeout(() => {
        iceRestartAnswerTimeoutRef.current = null;
        iceRestartInProgressRef.current = false;
        if (peerRef.current === peer && peer.signalingState === 'have-local-offer') {
          peer.setLocalDescription({ type: 'rollback' }).catch(() => {});
          setError('Could not reconnect. Check your internet connection and TURN relay settings.');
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

  const requestIceRestart = useCallback(() => {
    const peer = peerRef.current;
    if (!peer || !callIdRef.current) return;
    if (isCallerRef.current) {
      triggerRealIceRestart();
      return;
    }
    if (Date.now() - lastIceRestartRequestAtRef.current < 4000) return;
    lastIceRestartRequestAtRef.current = Date.now();
    sendSignalRef.current?.({
      callType: 'call-ice-restart-request',
      callId: callIdRef.current,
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
        if (iceRestartAnswerTimeoutRef.current) {
          window.clearTimeout(iceRestartAnswerTimeoutRef.current);
          iceRestartAnswerTimeoutRef.current = null;
        }
        if (iceRestartTimerRef.current) {
          window.clearTimeout(iceRestartTimerRef.current);
          iceRestartTimerRef.current = null;
        }
        if (timeoutRef.current) {
          window.clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
        setError('');
        callStateRef.current = 'connected';
        setCallState('connected');
        setIsRinging(false);
        stopCallSounds();
        // Re-emit remoteStream once ICE completes so any paused/pending video element starts playback immediately
        if (remoteStreamRef.current) {
          setRemoteStream(new MediaStream(remoteStreamRef.current.getTracks()));
        }
      } else if (state === 'checking') {
        if (!iceRestartTimerRef.current) {
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (peerRef.current === peer && peer.iceConnectionState === 'checking') {
              log('ICE still checking across networks after 7s, requesting ICE restart');
              requestIceRestart();
            }
          }, 7000);
        }
      } else if (state === 'disconnected') {
        log('ICE disconnected, scheduling ICE restart check');
        if (iceRestartTimerRef.current) {
          window.clearTimeout(iceRestartTimerRef.current);
        }
        iceRestartTimerRef.current = window.setTimeout(() => {
          iceRestartTimerRef.current = null;
          if (peerRef.current && (peerRef.current.iceConnectionState === 'disconnected' || peerRef.current.iceConnectionState === 'failed')) {
            requestIceRestart();
          }
        }, 3500);
      } else if (state === 'failed') {
        log('ICE failed, requesting ICE restart');
        setError('Retrying connection across networks...');
        requestIceRestart();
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
        log('Peer connection failed, requesting ICE restart');
        setError('Network connection failed. Trying to reconnect through the TURN relay...');
        requestIceRestart();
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

    // Caller ensures a bidirectional video transceiver exists so audio calls can seamlessly upgrade to video
    if (!remoteOffer) {
      const hasVideoSender = peer.getSenders?.().some((s) => s.track?.kind === 'video');
      if (!hasVideoSender && typeof peer.addTransceiver === 'function') {
        try {
          peer.addTransceiver('video', { direction: 'sendrecv' });
        } catch (tErr) {
          log('Transceiver add error:', tErr);
        }
      }
    }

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

  const startCall = useCallback(async (type) => {
    log('Attempting to start call, current state:', callStateRef.current);
    if (callStateRef.current !== 'idle' || peerRef.current) return;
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

      const peer = await createPeer(type, null);
      log('Peer created, creating offer');
      const offer = await peer.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await peer.setLocalDescription(offer);
      log('Local description set, sending call-offer');
      sendSignalRef.current?.({
        callType: 'call-offer',
        callId: callIdRef.current,
        callerId: currentUserId,
        mediaType: type,
        ringing: true,
        offer,
      });
    } catch (err) {
      console.error('Failed to start call:', err);
      stopCallSounds();
      setError(t('callError'));
      closePeer(false);
    }
  }, [closePeer, createPeer, stopCallSounds, t, currentUserId]);

  const acceptCall = useCallback(async (customOffer) => {
    // If customOffer is a DOM event or missing offer, fallback to pendingOfferRef.current
    const offerSignal = (customOffer && customOffer.offer) ? customOffer : pendingOfferRef.current;
    if (!offerSignal || !offerSignal.offer) {
      log('Cannot accept call: no valid offer signal available', offerSignal);
      return;
    }
    if (acceptingCallIdRef.current === offerSignal.callId) {
      log('Ignoring duplicate acceptCall for active offer ID', offerSignal.callId);
      return;
    }
    if (peerRef.current && callIdRef.current === offerSignal.callId) {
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

      sendSignalRef.current?.({
        callType: 'call-answer',
        callId: callIdRef.current,
        callerId: callerIdRef.current,
        answer,
      });

      pendingOfferRef.current = null;
    } catch (err) {
      console.error('Failed to accept call:', err);
      stopCallSounds();
      setError(t('acceptCallError'));
      closePeer(false);
    }
  }, [addIceCandidateSafe, closePeer, createPeer, flushPendingIceCandidates, stopCallSounds, t]);

  const toggleMuteAudio = useCallback(() => {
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
  }, []);

  const toggleMuteVideo = useCallback(async () => {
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

      if (peerRef.current) {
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
    log('Video mute toggle, now muted:', !nextEnabled);

    sendSignalRef.current?.({
      callType: 'media-toggle',
      callId: callIdRef.current || pendingOfferRef.current?.callId,
      mediaType: nextEnabled ? 'video' : 'voice',
      videoEnabled: nextEnabled,
    });
  }, [getVideoTrackOnly]);

  const switchCamera = useCallback(async () => {
    if (!peerRef.current || !localStreamRef.current) return;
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
      if (String(signal.senderId) === String(currentUserId)) return;
      if (signal.conversationId != null && String(signal.conversationId) !== String(conversationId)) return;

      if (signal.callType === 'call-offer') {
        // Handle seamless ICE restart / media renegotiation on an active call
        if (signal.renegotiate && peerRef.current && callIdRef.current === signal.callId && signal.offer) {
          const renegKey = `reneg-offer-${signal.callId}-${signal.offer.sdp?.length || 0}-${signal.offer.sdp?.slice(-24) || ''}`;
          if (handledEventsRef.current.has(renegKey)) return;
          handledEventsRef.current.add(renegKey);

          peerRef.current.setRemoteDescription(new RTCSessionDescription(signal.offer))
            .then(async () => {
              await flushPendingIceCandidates(peerRef.current);
              const answer = await peerRef.current.createAnswer();
              await peerRef.current.setLocalDescription(answer);
              sendSignalRef.current?.({
                callType: 'call-answer',
                callId: callIdRef.current,
                callerId: callerIdRef.current || signal.callerId || signal.senderId,
                renegotiate: true,
                answer,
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
        triggerRealIceRestart();
      } else if (signal.callType === 'call-answer' && peerRef.current) {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        const ansKey = `answer-${signal.callId}-${signal.renegotiate ? `${signal.answer?.sdp?.length || 0}-${signal.answer?.sdp?.slice(-32)}` : 'initial'}`;
        if (handledEventsRef.current.has(ansKey)) return;
        handledEventsRef.current.add(ansKey);

        log('Received call-answer signal');
        stopCallSounds();
        setIsRinging(false);
        const alreadyConnected =
          peerRef.current.iceConnectionState === 'connected' ||
          peerRef.current.iceConnectionState === 'completed' ||
          peerRef.current.connectionState === 'connected';
        if (!signal.renegotiate && !alreadyConnected) {
          callStateRef.current = 'connecting';
          setCallState('connecting');
        }

        if (timeoutRef.current) {
          window.clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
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

  // Initial auto-accept check if offer was preloaded in navigation state
  useEffect(() => {
    if (initialOffer?.offer && autoAccept && !autoAcceptExecutedRef.current) {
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
        peerRef.current?.close();
        peerRef.current = null;
        localStreamRef.current?.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }, 60);
    };
  }, [stopCallSounds]);

  return {
    callState,
    callType,
    isRinging,
    localStream,
    remoteStream,
    error,
    isMutedAudio,
    isMutedVideo,
    isRemoteVideoMuted,
    startCall,
    acceptCall: () => acceptCall(),
    endCall: () => closePeer(true),
    rejectCall: () => closePeer(true),
    toggleMuteAudio,
    toggleMuteVideo,
    switchCamera,
    facingMode,
  };
}
