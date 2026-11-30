import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { callSounds } from '../utils/callSounds';

// Debug flag – set to true to enable verbose logging
const DEBUG = true;

export function useWebRTCCall({ conversationId, currentUserId, sendSignal, onSignal, autoAccept = false, initialOffer = null }) {
  const { t } = useLanguage();
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const callIdRef = useRef(null);
  const pendingIceCandidatesRef = useRef([]);
  const timeoutRef = useRef(null);
  const currentFacingModeRef = useRef('user');
  const callerIdRef = useRef(null);
  const autoAcceptExecutedRef = useRef(false);

  const [callState, setCallState] = useState('idle'); // 'idle' | 'calling' | 'incoming' | 'connected'
  const [callType, setCallType] = useState(null); // 'voice' | 'video'
  const [isRinging, setIsRinging] = useState(true);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [error, setError] = useState('');
  const [isMutedAudio, setIsMutedAudio] = useState(false);
  const [isMutedVideo, setIsMutedVideo] = useState(false);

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

  const log = (...args) => {
    if (DEBUG) console.log('[WebRTCCall]', ...args);
  };

  const stopCallSounds = useCallback(() => {
    callSounds.stop();
  }, []);

  const closePeer = useCallback((notify = true) => {
    const activeCallId = callIdRef.current || pendingOfferRef.current?.callId;
    log('Closing peer, notify:', notify, 'activeCallId:', activeCallId);
    stopCallSounds();
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (notify && activeCallId) {
      sendSignal({
        callType: 'call-end',
        callId: activeCallId,
        callerId: callerIdRef.current || pendingOfferRef.current?.callerId || currentUserId,
        mediaType: callType || pendingOfferRef.current?.mediaType || 'voice',
        status: callState === 'connected' ? 'completed' : 'missed',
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
    setCallState('idle');
    setCallType(null);
    setIsRinging(false);
    setIsMutedAudio(false);
    setIsMutedVideo(false);
    pendingOfferRef.current = null;
    pendingIceCandidatesRef.current = [];
    callIdRef.current = null;
    autoAcceptExecutedRef.current = false;
  }, [callState, callType, sendSignal, stopCallSounds, currentUserId]);

  const getVideoTrackOnly = useCallback(async (facingMode = 'user') => {
    log('Getting video-only track for facingMode:', facingMode);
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
      const track = stream.getVideoTracks()[0];
      if (track) return { stream, track };
    } catch (e1) {
      log('Ideal facingMode failed, trying basic facingMode:', e1);
    }

    // 2. Try exact/simple facingMode constraint
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode },
      });
      const track = stream.getVideoTracks()[0];
      if (track) return { stream, track };
    } catch (e2) {
      log('Basic facingMode failed, trying enumerateDevices:', e2);
    }

    // 3. Fallback: enumerate video inputs and select matching deviceId
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter((d) => d.kind === 'videoinput');
      if (videoDevices.length > 0) {
        let chosen = videoDevices.find((d) =>
          facingMode === 'environment'
            ? /back|rear|environment/i.test(d.label)
            : /front|user/i.test(d.label)
        );
        if (!chosen) {
          chosen = facingMode === 'environment' && videoDevices.length > 1
            ? videoDevices[1]
            : videoDevices[0];
        }
        if (chosen?.deviceId) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { deviceId: { exact: chosen.deviceId } },
          });
          const track = stream.getVideoTracks()[0];
          if (track) return { stream, track };
        }
      }
    } catch (e3) {
      log('enumerateDevices fallback failed:', e3);
    }

    // 4. Final fallback: simple video: true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
      const track = stream.getVideoTracks()[0];
      if (track) return { stream, track };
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
        log('Advanced video constraints failed, trying basic video:', err);
        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: true,
          });
        } catch (basicErr) {
          log('Video unavailable, falling back to voice only:', basicErr);
          return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false,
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

  const createPeer = useCallback(async (type) => {
    log('Creating peer for type', type);
    const stream = await getMediaStream(type, currentFacingModeRef.current);
    log('Acquired local media stream', stream);

    // Global STUN and Multi-Network TURN Relays (enables cross-network 4G/5G/WiFi calls)
    const iceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' },
      { urls: 'stun:stun4.l.google.com:19302' },
      { urls: 'stun:global.stun.twilio.com:3478' },
      { urls: 'stun:stun.services.mozilla.com' },
      // Public Open TURN Relays (UDP & TLS/TCP for symmetric NAT & mobile carrier traversal)
      {
        urls: [
          'turn:openrelay.metered.ca:80',
          'turn:openrelay.metered.ca:443',
          'turn:openrelay.metered.ca:443?transport=tcp',
          'turns:openrelay.metered.ca:443?transport=tcp',
        ],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ];

    const turnUrls = (import.meta.env.VITE_TURN_URLS || import.meta.env.VITE_TURN_URL || '')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean);
    const turnUsername = import.meta.env.VITE_TURN_USERNAME;
    const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL;

    if (turnUrls.length > 0 && turnUsername && turnCredential) {
      iceServers.unshift({
        urls: turnUrls,
        username: turnUsername,
        credential: turnCredential,
      });
    }

    const peer = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 10,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    stream.getTracks().forEach((track) => peer.addTrack(track, stream));

    // Guarantee video transceiver exists so both audio and video calls can send & receive video dynamically
    const hasVideoSender = peer.getSenders?.().some((s) => s.track?.kind === 'video');
    if (!hasVideoSender && typeof peer.addTransceiver === 'function') {
      try {
        peer.addTransceiver('video', { direction: 'sendrecv' });
      } catch (tErr) {
        log('Transceiver add error:', tErr);
      }
    }

    peer.onicecandidate = (event) => {
      if (event.candidate && event.candidate.candidate) {
        log('Sending ICE candidate', event.candidate.candidate);
        sendSignal({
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
      log('Received remote track', event.track.kind, event.streams);
      stopCallSounds();
      setIsRinging(false);
      setCallState('connected');

      let remoteMediaStream = event.streams?.[0];
      if (!remoteMediaStream) {
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        remoteStreamRef.current.addTrack(event.track);
        remoteMediaStream = remoteStreamRef.current;
      } else {
        remoteStreamRef.current = remoteMediaStream;
      }
      setRemoteStream(remoteMediaStream);
      log('Updated remote stream with tracks:', remoteMediaStream.getTracks().map((t) => t.kind));
    };

    peer.oniceconnectionstatechange = () => {
      log('ICE connection state changed to', peer.iceConnectionState);
      if (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed') {
        setError('');
        setCallState('connected');
        setIsRinging(false);
        stopCallSounds();
      } else if (peer.iceConnectionState === 'disconnected') {
        log('ICE disconnected, attempting graceful reconnection');
        if (typeof peer.restartIce === 'function') {
          peer.restartIce();
        }
      } else if (peer.iceConnectionState === 'failed') {
        log('ICE failed, triggering ICE restart');
        if (typeof peer.restartIce === 'function') {
          peer.restartIce();
        } else {
          setError(t('connectionError'));
        }
      }
    };

    peer.onconnectionstatechange = () => {
      log('Connection state changed to', peer.connectionState);
      if (peer.connectionState === 'connected') {
        setError('');
        setCallState('connected');
        setIsRinging(false);
        stopCallSounds();
        callSounds.playConnectedSound();
      } else if (peer.connectionState === 'failed') {
        log('Connection state failed');
        if (typeof peer.restartIce === 'function') {
          peer.restartIce();
        } else {
          setError(t('connectionError'));
        }
      }
    };

    peerRef.current = peer;
    localStreamRef.current = stream;
    setLocalStream(stream);
    setCallType(type);
    return peer;
  }, [getMediaStream, sendSignal, stopCallSounds, t]);

  const startCall = useCallback(async (type) => {
    log('Attempting to start call, current state:', callState);
    if (callState !== 'idle') return;
    try {
      setError('');
      setCallState('calling');
      setIsRinging(true);
      callSounds.startOutgoingRingback();

      callIdRef.current = `${currentUserId}-${Date.now()}`;
      callerIdRef.current = currentUserId;
      timeoutRef.current = window.setTimeout(() => closePeer(true), 45000);

      const peer = await createPeer(type);
      log('Peer created, creating offer');
      const offer = await peer.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await peer.setLocalDescription(offer);
      log('Local description set, sending signal');
      sendSignal({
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
  }, [callState, closePeer, createPeer, sendSignal, stopCallSounds, t, currentUserId]);

  const acceptCall = useCallback(async (customOffer) => {
    // If customOffer is a DOM event or missing offer, fallback to pendingOfferRef.current
    const offerSignal = (customOffer && customOffer.offer) ? customOffer : pendingOfferRef.current;
    if (!offerSignal || !offerSignal.offer) {
      log('Cannot accept call: no valid offer signal available', offerSignal);
      return;
    }
    try {
      log('Accepting call with offer ID', offerSignal.callId);
      // Immediately stop all ringing sounds on pickup
      stopCallSounds();
      setIsRinging(false);
      setCallState('connecting');
      setError('');

      callIdRef.current = offerSignal.callId;
      callerIdRef.current = offerSignal.callerId || offerSignal.senderId;

      // Notify caller that call was received / picked up
      sendSignal({
        callType: 'call-received',
        callId: offerSignal.callId,
      });

      const queuedCandidates = (offerSignal.pendingIceCandidates || [])
        .map((candidate) => (candidate ? new RTCIceCandidate(candidate) : null))
        .filter(Boolean);

      const peer = await createPeer(offerSignal.mediaType);
      await peer.setRemoteDescription(new RTCSessionDescription(offerSignal.offer));
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);

      // Add queued ICE candidates
      for (const candidate of queuedCandidates) {
        await peer.addIceCandidate(candidate).catch(() => {});
      }
      for (const candidate of pendingIceCandidatesRef.current) {
        await peer.addIceCandidate(candidate).catch(() => {});
      }
      pendingIceCandidatesRef.current = [];

      sendSignal({
        callType: 'call-answer',
        callId: callIdRef.current,
        callerId: callerIdRef.current,
        answer,
      });

      callSounds.playConnectedSound();

      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      pendingOfferRef.current = null;
    } catch (err) {
      console.error('Failed to accept call:', err);
      stopCallSounds();
      setError(t('acceptCallError'));
      closePeer(false);
    }
  }, [closePeer, createPeer, sendSignal, stopCallSounds, t]);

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
        const senders = peerRef.current.getSenders ? peerRef.current.getSenders() : [];
        let videoSender = senders.find((s) => s.track && s.track.kind === 'video');
        if (!videoSender) {
          videoSender = senders.find((s) => !s.track);
        }
        if (videoSender && typeof videoSender.replaceTrack === 'function') {
          await videoSender.replaceTrack(newTrack);
          log('Replaced track on existing video sender');
        } else if (typeof peerRef.current.addTrack === 'function') {
          peerRef.current.addTrack(newTrack, localStreamRef.current);
          log('Added video track to peer connection');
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
    try {
      const nextFacing = currentFacingModeRef.current === 'user' ? 'environment' : 'user';

      // 1. Fetch the new video track FIRST, keeping the existing track untouched if it fails
      const { track: newVideoTrack } = await getVideoTrackOnly(nextFacing);
      if (!newVideoTrack) {
        log('Could not obtain new camera track for facingMode', nextFacing);
        return;
      }

      currentFacingModeRef.current = nextFacing;

      // Keep user's current mute state
      newVideoTrack.enabled = !isMutedVideo;

      // 2. Now stop and remove old video tracks cleanly
      const oldVideoTracks = localStreamRef.current.getVideoTracks();
      oldVideoTracks.forEach((t) => {
        try {
          t.stop();
        } catch (_) {}
        localStreamRef.current.removeTrack(t);
      });

      // 3. Add new video track to local stream
      localStreamRef.current.addTrack(newVideoTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));

      // 4. Replace track on RTCRtpSender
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
      log('Successfully switched camera to', nextFacing);
    } catch (err) {
      console.warn('Switch camera error:', err);
    }
  }, [isMutedVideo, getVideoTrackOnly]);

  // Handle incoming signals
  useEffect(() => {
    if (!onSignal || !conversationId) return;
    if (String(onSignal.senderId) === String(currentUserId)) return;

    if (onSignal.callType === 'call-offer') {
      callIdRef.current = onSignal.callId;
      callerIdRef.current = onSignal.callerId || onSignal.senderId;
      pendingOfferRef.current = onSignal;
      setCallType(onSignal.mediaType);

      if (autoAccept && !autoAcceptExecutedRef.current) {
        autoAcceptExecutedRef.current = true;
        log('Auto-accepting incoming call from signal');
        stopCallSounds();
        acceptCall(onSignal);
      } else if (callState === 'idle') {
        setCallState('incoming');
        setIsRinging(true);
        callSounds.startIncomingRingtone();
        log('Received call offer, set to incoming');
      }
    } else if (onSignal.callType === 'call-received' && onSignal.callId === callIdRef.current) {
      log('Remote side received call');
    } else if (onSignal.callType === 'call-answer' && peerRef.current) {
      log('Received call-answer signal');
      stopCallSounds();
      setIsRinging(false);
      setCallState('connected');

      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }

      peerRef.current.setRemoteDescription(new RTCSessionDescription(onSignal.answer))
        .then(async () => {
          for (const candidate of pendingIceCandidatesRef.current) {
            await peerRef.current.addIceCandidate(candidate).catch(() => {});
          }
          pendingIceCandidatesRef.current = [];
          setCallState('connected');
          setIsRinging(false);
          stopCallSounds();
          callSounds.playConnectedSound();
          log('Call answered, remote description set successfully');
        })
        .catch((err) => {
          log('Failed to set remote description on answer:', err);
          setError(t('connectionError'));
        });
    } else if (onSignal.callType === 'ice-candidate') {
      if (onSignal.candidate && onSignal.candidate.candidate) {
        const candidate = new RTCIceCandidate(onSignal.candidate);
        if (peerRef.current?.remoteDescription && peerRef.current.remoteDescription.type) {
          peerRef.current.addIceCandidate(candidate).catch(() => {});
        } else {
          pendingIceCandidatesRef.current.push(candidate);
        }
        log('Received ICE candidate from remote');
      }
    } else if (onSignal.callType === 'media-toggle') {
      log('Received media-toggle signal:', onSignal);
      if (onSignal.videoEnabled) {
        setCallType('video');
      }
    } else if (onSignal.callType === 'call-end') {
      log('Remote ended or cancelled call, tearing down local call');
      stopCallSounds();
      callSounds.playEndedSound();
      closePeer(false);
    }
  }, [callState, closePeer, conversationId, currentUserId, onSignal, stopCallSounds, t, autoAccept, acceptCall]);

  // Initial auto-accept check if offer was preloaded in state
  useEffect(() => {
    if (initialOffer?.offer && autoAccept && !autoAcceptExecutedRef.current) {
      autoAcceptExecutedRef.current = true;
      callIdRef.current = initialOffer.callId;
      callerIdRef.current = initialOffer.callerId || initialOffer.senderId;
      pendingOfferRef.current = initialOffer;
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
    const timeoutId = window.setTimeout(() => closePeer(true), 45000);
    return () => window.clearTimeout(timeoutId);
  }, [callState, closePeer]);

  // Teardown cleanup on page unmount / navigation
  useEffect(() => {
    return () => {
      stopCallSounds();
      const activeCallId = callIdRef.current || pendingOfferRef.current?.callId;
      if (callStateRef.current !== 'idle' && activeCallId) {
        sendSignalRef.current?.({
          callType: 'call-end',
          callId: activeCallId,
          callerId: callerIdRef.current || pendingOfferRef.current?.callerId || currentUserId,
          mediaType: callTypeRef.current || pendingOfferRef.current?.mediaType || 'voice',
          status: callStateRef.current === 'connected' ? 'completed' : 'missed',
        });
      }
      peerRef.current?.close();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, [stopCallSounds, currentUserId]);

  return {
    callState,
    callType,
    isRinging,
    localStream,
    remoteStream,
    error,
    isMutedAudio,
    isMutedVideo,
    startCall,
    acceptCall: () => acceptCall(),
    endCall: () => closePeer(true),
    rejectCall: () => closePeer(true),
    toggleMuteAudio,
    toggleMuteVideo,
    switchCamera,
    facingMode: currentFacingModeRef.current,
  };
}
