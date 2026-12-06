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
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'stun:stun.stunprotocol.org:3478' },
];

function hasTurnEntry(servers) {
  return Array.isArray(servers) && servers.some((s) => {
    const urls = Array.isArray(s?.urls) ? s.urls.join(',') : String(s?.urls || '');
    const lower = urls.toLowerCase();
    return lower.includes('turn:') || lower.includes('turns:');
  });
}

let cachedIceServersPromise = null;
let cachedIceServersTimestamp = 0;

async function fetchIceServersConfig(forceRefresh = false) {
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

    // 2. Fetch backend dynamic ICE/TURN servers (Cloudflare / Metered / Coturn HMAC)
    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('ICE config timeout')), 3000)
      );
      const res = await Promise.race([api.get('/calls/ice-servers'), timeoutPromise]);
      const backendServers = res?.data?.iceServers;
      if (Array.isArray(backendServers) && backendServers.length > 0) {
        return backendServers;
      }
    } catch (err) {
      if (DEBUG) console.warn('[WebRTCCall] ICE config fetch failed, using STUN fallback:', err?.message || err);
      // Do not cache transient cold-start failures for 10 minutes
      cachedIceServersPromise = null;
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
  const currentFacingModeRef = useRef('user');
  const callerIdRef = useRef(null);
  const isCallerRef = useRef(false);
  const autoAcceptExecutedRef = useRef(false);
  const acceptingCallIdRef = useRef(null);
  const lastInitialOfferIdRef = useRef(null);

  const [callState, setCallState] = useState('idle'); // 'idle' | 'calling' | 'incoming' | 'connecting' | 'connected'
  const [callType, setCallType] = useState(null); // 'voice' | 'video'
  const [isRinging, setIsRinging] = useState(true);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [remoteMediaVersion, setRemoteMediaVersion] = useState(0);
  const [error, setError] = useState('');
  const [isMutedAudio, setIsMutedAudio] = useState(false);
  const [isMutedVideo, setIsMutedVideo] = useState(false);
  const [remoteVideoEnabled, setRemoteVideoEnabled] = useState(true);
  const [facingMode, setFacingMode] = useState('user');
  const [iceState, setIceState] = useState('new');
  const [hasTurn, setHasTurn] = useState(true);
  const [isFlippingCamera, setIsFlippingCamera] = useState(false);

  const callStateRef = useRef(callState);
  const callTypeRef = useRef(callType);
  const sendSignalRef = useRef(sendSignal);
  const currentUserIdRef = useRef(currentUserId);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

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
    fetchIceServersConfig()
      .then((servers) => setHasTurn(hasTurnEntry(servers)))
      .catch(() => {});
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
    setRemoteMediaVersion(0);
    callStateRef.current = 'idle';
    setCallState('idle');
    callTypeRef.current = null;
    setCallType(null);
    setIsRinging(false);
    setIsMutedAudio(false);
    setIsMutedVideo(false);
    setRemoteVideoEnabled(true);
    setIceState('new');
    setIsFlippingCamera(false);
    pendingOfferRef.current = null;
    pendingIceCandidatesRef.current = [];
    seenCandidatesRef.current.clear();
    handledEventsRef.current.clear();
    callIdRef.current = null;
    isCallerRef.current = false;
    autoAcceptExecutedRef.current = false;
    acceptingCallIdRef.current = null;
    lastInitialOfferIdRef.current = null;
  }, [stopCallSounds, currentUserId]);

  const getVideoTrackOnly = useCallback(async (requestedFacing = 'user', avoidDeviceId = null, strictFacingCheck = false) => {
    log('Getting video-only track for facingMode:', requestedFacing, 'avoidDeviceId:', avoidDeviceId);
    const takeVideoTrack = (stream, allowAnyFacing = false) => {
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
      if (!allowAnyFacing && strictFacingCheck && settings.facingMode && settings.facingMode !== requestedFacing) {
        stream.getTracks().forEach((item) => item.stop());
        return null;
      }
      return { stream, track };
    };

    // 1. Exact facingMode constraint (most reliable on iOS Safari & Chrome Mobile once old camera is released)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { exact: requestedFacing } },
      });
      const result = takeVideoTrack(stream, true);
      if (result) return result;
    } catch (e0) {
      log('Exact facingMode request failed, trying ideal:', e0);
    }

    // 2. Ideal facingMode with standard HD constraints
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: requestedFacing },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
      });
      const result = takeVideoTrack(stream);
      if (result) return result;
    } catch (e1) {
      log('Ideal facingMode failed, trying enumerateDevices:', e1);
    }

    // 3. Fallback: enumerate video inputs and pick the opposite lens by deviceId
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');
      if (videoDevices.length > 0) {
        let chosen = videoDevices.find((d) => d.deviceId && d.deviceId !== avoidDeviceId && (
          requestedFacing === 'environment'
            ? /back|rear|environment|camera 0|camera2 0/i.test(d.label)
            : /front|user|camera 1|camera2 1/i.test(d.label)
        ));
        if (!chosen && avoidDeviceId) {
          chosen = videoDevices.find((d) => d.deviceId && d.deviceId !== avoidDeviceId);
        }
        if (!chosen && videoDevices.length > 1) {
          chosen = requestedFacing === 'environment' ? videoDevices[videoDevices.length - 1] : videoDevices[0];
        }
        if (!chosen) {
          chosen = videoDevices[0];
        }
        if (chosen?.deviceId) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { deviceId: { exact: chosen.deviceId } },
          });
          const result = takeVideoTrack(stream, true);
          if (result) return result;
        }
      }
    } catch (e3) {
      log('enumerateDevices fallback failed:', e3);
    }

    // 4. Final generic fallback
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: requestedFacing },
      });
      const result = takeVideoTrack(stream, true);
      if (result) return result;
    } catch (e4) {
      log('Simple facingMode fallback failed:', e4);
    }

    return { stream: null, track: null };
  }, []);

  const getMediaStream = useCallback(async (type, facingMode = 'user') => {
    log('Getting media stream for', type, 'facingMode', facingMode);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Camera and microphone require a secure HTTPS connection.');
    }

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
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
      } catch (err) {
        log('HD video constraints failed, trying basic video:', err);
        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: true,
          });
        } catch (basicErr) {
          // Brief retry in case camera hardware was still releasing from a previous modal/tab
          await new Promise((resolve) => setTimeout(resolve, 180));
          try {
            return await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: true,
            });
          } catch (retryErr) {
            // Graceful fallback: allow audio-only local capture so the user can STILL see remote peer's camera!
            log('Camera unavailable, falling back to audio-only while receiving remote video:', retryErr || basicErr);
            const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: false,
            });
            audioOnlyStream._cameraUnavailable = true;
            return audioOnlyStream;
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

  const triggerRealIceRestart = useCallback(async (allowRequestFallback = false) => {
    const peer = peerRef.current;
    if (!peer || !callIdRef.current) return;
    if (!isCallerRef.current) {
      if (allowRequestFallback) {
        log('Requesting caller to perform ICE restart');
        sendSignalRef.current?.({
          callType: 'ice-restart-request',
          callId: callIdRef.current,
          callerId: callerIdRef.current || currentUserId,
        });
      }
      return;
    }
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
    } catch (err) {
      log('ICE restart offer failed:', err);
    }
  }, [currentUserId]);

  const createPeer = useCallback(async (type, remoteOffer = null) => {
    log('Creating peer for type', type, 'hasRemoteOffer:', Boolean(remoteOffer));
    const [stream, iceServers] = await Promise.all([
      getMediaStream(type, currentFacingModeRef.current),
      fetchIceServersConfig(),
    ]);
    setHasTurn(hasTurnEntry(iceServers));
    log('Acquired local media stream & ICE servers:', iceServers.length, 'hasTurn:', hasTurnEntry(iceServers));

    const peer = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 2,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    peer.onicecandidate = (event) => {
      if (event.candidate && event.candidate.candidate) {
        log('Sending ICE candidate', event.candidate.candidate);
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

    peer.ontrack = (event) => {
      log('Received remote track', event.track.kind, 'id:', event.track.id, 'muted:', event.track.muted);

      if (!remoteStreamRef.current) {
        remoteStreamRef.current = new MediaStream();
      }
      const alreadyHasTrack = remoteStreamRef.current
        .getTracks()
        .some((existing) => existing.id === event.track.id);
      if (!alreadyHasTrack) {
        remoteStreamRef.current.addTrack(event.track);
      }

      // Keep the SAME MediaStream reference so <video>.srcObject never resets mid-call,
      // and bump remoteMediaVersion so CallPanel re-checks newly added/unmuted tracks.
      const notifyTrackChange = () => {
        setRemoteStream(remoteStreamRef.current);
        setRemoteMediaVersion((v) => v + 1);
      };

      event.track.onunmute = () => {
        notifyTrackChange();
        if (
          peer.iceConnectionState === 'connected' ||
          peer.iceConnectionState === 'completed' ||
          (event.track.kind === 'video' && !event.track.muted)
        ) {
          stopCallSounds();
          setIsRinging(false);
          callStateRef.current = 'connected';
          setCallState('connected');
        }
      };
      event.track.onmute = notifyTrackChange;
      event.track.onended = notifyTrackChange;
      notifyTrackChange();

      if (event.track.kind === 'video') {
        callTypeRef.current = 'video';
        setCallType('video');
      }
    };

    peer.oniceconnectionstatechange = () => {
      const state = peer.iceConnectionState;
      setIceState(state);
      log('ICE connection state changed to', state);
      if (state === 'connected' || state === 'completed') {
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
      } else if (state === 'checking') {
        if (isCallerRef.current && !iceRestartTimerRef.current) {
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (peerRef.current && peerRef.current.iceConnectionState === 'checking') {
              triggerRealIceRestart();
            }
          }, 15000);
        }
      } else if (state === 'disconnected') {
        log('ICE disconnected, scheduling ICE restart check');
        if (!iceRestartTimerRef.current) {
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (peerRef.current && (peerRef.current.iceConnectionState === 'disconnected' || peerRef.current.iceConnectionState === 'failed')) {
              triggerRealIceRestart();
            }
          }, 3500);
        }
      } else if (state === 'failed') {
        log('ICE failed, triggering ICE restart immediately');
        triggerRealIceRestart();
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
        log('Peer connection failed, triggering real ICE restart');
        triggerRealIceRestart();
      }
    };

    // CRITICAL RFC 8829 rule:
    // If Callee has remoteOffer, apply setRemoteDescription BEFORE adding local tracks so m-lines match 1-to-1.
    if (remoteOffer) {
      await peer.setRemoteDescription(new RTCSessionDescription(remoteOffer));
    }

    stream.getTracks().forEach((track) => peer.addTrack(track, stream));

    // Explicitly ensure bidirectional sendrecv when sending local video & audio tracks
    if (typeof peer.getTransceivers === 'function') {
      const hasLocalCam = stream.getVideoTracks().length > 0;
      peer.getTransceivers().forEach((tr) => {
        const kind = tr.sender?.track?.kind || tr.receiver?.track?.kind;
        if (kind === 'video' && hasLocalCam && tr.direction !== 'sendrecv') {
          try {
            tr.direction = 'sendrecv';
          } catch {}
        }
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

    if (stream._cameraUnavailable && type === 'video') {
      setIsMutedVideo(true);
      setError('Camera unavailable or blocked — tap Video to retry camera access.');
    }

    peerRef.current = peer;
    localStreamRef.current = stream;
    setLocalStream(stream);
    callTypeRef.current = type;
    setCallType(type);
    return peer;
  }, [getMediaStream, stopCallSounds, triggerRealIceRestart]);

  const addIceCandidateSafe = useCallback(async (peer, rawCandidate) => {
    if (!peer || !rawCandidate || !rawCandidate.candidate) return;
    const key = `${rawCandidate.sdpMid || ''}|${rawCandidate.sdpMLineIndex ?? ''}|${rawCandidate.candidate}`;
    if (seenCandidatesRef.current.has(key)) return;
    seenCandidatesRef.current.add(key);

    try {
      const candidate = new RTCIceCandidate(rawCandidate);
      if (peer.remoteDescription && peer.remoteDescription.type) {
        await peer.addIceCandidate(candidate).catch(() => {});
      } else {
        pendingIceCandidatesRef.current.push(candidate);
      }
    } catch {
      // ignore invalid candidate
    }
  }, []);

  const startCall = useCallback(async (type) => {
    log('Attempting to start call, current state:', callStateRef.current);
    if (callStateRef.current !== 'idle' || peerRef.current) return;
    try {
      setError('');
      isCallerRef.current = true;
      callStateRef.current = 'calling';
      setCallState('calling');
      setIsRinging(true);
      callSounds.startOutgoingRingback();

      callIdRef.current = `${currentUserId}-${Date.now()}`;
      callerIdRef.current = currentUserId;
      seenCandidatesRef.current.clear();
      handledEventsRef.current.clear();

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
    acceptingCallIdRef.current = offerSignal.callId;
    try {
      log('Accepting call with offer ID', offerSignal.callId);
      isCallerRef.current = false;
      stopCallSounds();
      setIsRinging(false);
      callStateRef.current = 'connecting';
      setCallState('connecting');
      setError('');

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
      for (const candidate of pendingIceCandidatesRef.current) {
        await peer.addIceCandidate(candidate).catch(() => {});
      }
      pendingIceCandidatesRef.current = [];

      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);

      sendSignalRef.current?.({
        callType: 'call-answer',
        callId: callIdRef.current,
        callerId: callerIdRef.current,
        answer,
      });

      if (localStreamRef.current?._cameraUnavailable) {
        sendSignalRef.current?.({
          callType: 'media-toggle',
          callId: callIdRef.current,
          mediaType: 'voice',
          videoEnabled: false,
        });
      }

      pendingOfferRef.current = null;
    } catch (err) {
      console.error('Failed to accept call:', err);
      stopCallSounds();
      setError(t('acceptCallError'));
      closePeer(false);
    }
  }, [addIceCandidateSafe, closePeer, createPeer, stopCallSounds, t]);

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
      setError('');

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
          if (videoTransceiver && videoTransceiver.direction !== 'sendrecv') {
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
    if (!peerRef.current || !localStreamRef.current || isFlippingCamera) return;
    setIsFlippingCamera(true);
    const prevFacing = currentFacingModeRef.current || 'user';
    const nextFacing = prevFacing === 'user' ? 'environment' : 'user';
    const oldVideoTracks = localStreamRef.current.getVideoTracks();
    const currentDeviceId = oldVideoTracks[0]?.getSettings?.().deviceId || null;
    let acquiredTrack = null;

    try {
      // Mobile hardware only allows one open camera at a time:
      // Stop existing tracks BEFORE opening the opposite camera!
      oldVideoTracks.forEach((track) => {
        try {
          localStreamRef.current.removeTrack(track);
          track.stop();
        } catch {}
      });
      await new Promise((resolve) => setTimeout(resolve, 90));

      let result = await getVideoTrackOnly(nextFacing, currentDeviceId, false);
      let appliedFacing = nextFacing;

      // If no second camera exists or opening failed, restore previous camera so video stays alive
      if (!result?.track) {
        log('Opposite camera unavailable, restoring previous camera:', prevFacing);
        result = await getVideoTrackOnly(prevFacing, null, false);
        appliedFacing = prevFacing;
      }

      if (!result?.track) {
        setError('Could not access camera. Check camera permissions.');
        return;
      }

      acquiredTrack = result.track;
      acquiredTrack.enabled = !isMutedVideo;
      localStreamRef.current.addTrack(acquiredTrack);

      const senders = peerRef.current.getSenders ? peerRef.current.getSenders() : [];
      let videoSender = senders.find((s) => s.track && s.track.kind === 'video')
        || senders.find((s) => !s.track);
      if (videoSender && typeof videoSender.replaceTrack === 'function') {
        await videoSender.replaceTrack(acquiredTrack);
        log('Replaced sender video track to', appliedFacing);
      } else if (typeof peerRef.current.addTrack === 'function') {
        peerRef.current.addTrack(acquiredTrack, localStreamRef.current);
      }

      currentFacingModeRef.current = appliedFacing;
      setFacingMode(appliedFacing);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      acquiredTrack = null;
      setError('');
      log('Successfully switched camera to', appliedFacing);
    } catch (err) {
      console.warn('Switch camera error:', err);
      if (acquiredTrack) {
        try {
          localStreamRef.current?.removeTrack(acquiredTrack);
          acquiredTrack.stop();
        } catch {}
      }
      setError('Could not switch camera on this device.');
    } finally {
      setIsFlippingCamera(false);
    }
  }, [isMutedVideo, isFlippingCamera, getVideoTrackOnly]);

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
      } else if (signal.callType === 'call-answer' && peerRef.current) {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        const ansKey = `answer-${signal.callId}-${signal.renegotiate ? signal.answer?.sdp?.slice(-24) : 'initial'}`;
        if (handledEventsRef.current.has(ansKey)) return;
        handledEventsRef.current.add(ansKey);

        log('Received call-answer signal');
        stopCallSounds();
        setIsRinging(false);
        callStateRef.current = 'connecting';
        setCallState('connecting');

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
            for (const candidate of pendingIceCandidatesRef.current) {
              await peerRef.current.addIceCandidate(candidate).catch(() => {});
            }
            pendingIceCandidatesRef.current = [];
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
            const key = `${signal.candidate.sdpMid || ''}|${signal.candidate.sdpMLineIndex ?? ''}|${signal.candidate.candidate}`;
            if (!seenCandidatesRef.current.has(key)) {
              seenCandidatesRef.current.add(key);
              pendingIceCandidatesRef.current.push(new RTCIceCandidate(signal.candidate));
            }
          }
          log('Received ICE candidate from remote');
        }
      } else if (signal.callType === 'media-toggle') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        log('Received media-toggle signal:', signal);
        if (typeof signal.videoEnabled === 'boolean') {
          setRemoteVideoEnabled(signal.videoEnabled);
        }
        if (signal.videoEnabled) {
          callTypeRef.current = 'video';
          setCallType('video');
        }
      } else if (signal.callType === 'ice-restart-request') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        if (isCallerRef.current) {
          triggerRealIceRestart(false);
        }
      } else if (signal.callType === 'call-end') {
        if (signal.callId && callIdRef.current && signal.callId !== callIdRef.current) return;
        log('Remote ended or cancelled call, tearing down local call');
        stopCallSounds();
        callSounds.playEndedSound();
        closePeer(false);
      }
    },
    [acceptCall, addIceCandidateSafe, autoAccept, closePeer, conversationId, currentUserId, stopCallSounds, t, triggerRealIceRestart]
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

  const lastConvIdRef = useRef(conversationId);

  // Reset peer/state cleanly only if user switches to a different conversation without unmounting Chat
  useEffect(() => {
    if (lastConvIdRef.current && String(lastConvIdRef.current) !== String(conversationId)) {
      if (callStateRef.current !== 'idle') {
        closePeer(false);
      }
      lastInitialOfferIdRef.current = null;
      acceptingCallIdRef.current = null;
      autoAcceptExecutedRef.current = false;
    }
    lastConvIdRef.current = conversationId;
  }, [conversationId, closePeer]);

  // Initial auto-accept check if offer was preloaded in navigation state
  useEffect(() => {
    if (initialOffer?.offer && autoAccept && !autoAcceptExecutedRef.current && lastInitialOfferIdRef.current !== initialOffer.callId) {
      lastInitialOfferIdRef.current = initialOffer.callId;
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

  // Manual-only hangup: never auto-end unanswered calls; keep open until caller or callee taps End/Decline

  // Teardown cleanup only on true component unmount
  useEffect(() => {
    return () => {
      callSounds.stop();
      const activeCallId = callIdRef.current || pendingOfferRef.current?.callId;
      if (callStateRef.current !== 'idle' && activeCallId) {
        sendSignalRef.current?.({
          callType: 'call-end',
          callId: activeCallId,
          callerId: callerIdRef.current || pendingOfferRef.current?.callerId || currentUserIdRef.current,
          mediaType: callTypeRef.current || pendingOfferRef.current?.mediaType || 'voice',
          status: callStateRef.current === 'connected' ? 'completed' : 'missed',
        });
      }
      peerRef.current?.close();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      if (iceRestartTimerRef.current) window.clearTimeout(iceRestartTimerRef.current);
    };
  }, []);

  return {
    callState,
    callType,
    isRinging,
    localStream,
    remoteStream,
    remoteMediaVersion,
    error,
    isMutedAudio,
    isMutedVideo,
    remoteVideoEnabled,
    iceState,
    hasTurn,
    isFlippingCamera,
    retryConnection: () => {
      fetchIceServersConfig(true)
        .then((servers) => {
          setHasTurn(hasTurnEntry(servers));
          if (peerRef.current && typeof peerRef.current.setConfiguration === 'function') {
            try {
              peerRef.current.setConfiguration({ iceServers: servers });
            } catch {}
          }
        })
        .catch(() => {});
      triggerRealIceRestart(true);
    },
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
