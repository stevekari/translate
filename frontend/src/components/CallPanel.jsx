import { useEffect, useRef, useState, useCallback } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { resolveAvatarUrl, handleAvatarError, getInitials } from '../utils/avatarUrl';
import { quickTranslate } from '../api/conversationApi';
import { createSpeechRecognizer, speakText } from '../utils/speechUtils';

const SUBTITLE_LANGUAGES = [
  { code: 'en', label: 'EN', name: 'English', flag: '🇬🇧' },
  { code: 'es', label: 'ES', name: 'Español', flag: '🇪🇸' },
  { code: 'tw', label: 'TWI', name: 'Twi', flag: '🇬🇭' },
];

export default function CallPanel({
  callState,
  callStatus = 'idle',
  callType,
  isRinging,
  localStream,
  remoteStream,
  error,
  friend,
  currentUser,
  isMutedAudio = false,
  isMutedVideo = false,
  isRemoteVideoMuted = false,
  facingMode = 'user',
  lowDataMode = false,
  networkStats = { quality: 'good', rttMs: null, packetLossPct: 0, transportMode: 'auto' },
  connectionFailed = false,
  autoVoiceProtected = false,
  remoteCaption = null,
  toggleMuteAudio,
  toggleMuteVideo,
  toggleLowDataMode,
  retryReconnect,
  sendLiveCaption,
  switchCamera,
  onAccept,
  onEnd,
}) {
  const { t, language: appLang } = useLanguage();
  const [durationSec, setDurationSec] = useState(0);
  const [isSwapped, setIsSwapped] = useState(false);
  const [pipCorner, setPipCorner] = useState('top-right'); // 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasRemoteLiveTrack, setHasRemoteLiveTrack] = useState(false);
  const [hasRemoteVideoFrame, setHasRemoteVideoFrame] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isSpeakerphone, setIsSpeakerphone] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState(() => {
    const pref = String(currentUser?.preferredLanguage || appLang || 'en').toLowerCase();
    if (pref.startsWith('es')) return 'es';
    if (pref.startsWith('tw') || pref.startsWith('ak')) return 'tw';
    return 'en';
  });
  const [speakSubtitlesAloud, setSpeakSubtitlesAloud] = useState(false);
  const [myLiveTranscript, setMyLiveTranscript] = useState('');
  const [translatedSubtitle, setTranslatedSubtitle] = useState(null);

  const overlayRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const remoteAudioStreamRef = useRef(null);
  const lastAudioTrackKeyRef = useRef('');
  const speakerAudioCtxRef = useRef(null);
  const speakerGainNodeRef = useRef(null);
  const speakerSourceStreamIdRef = useRef('');
  const recognizerRef = useRef(null);
  const mainVideoRef = useRef(null);
  const pipVideoRef = useRef(null);

  const connected = callState === 'connected';
  const incoming = callState === 'incoming';
  const calling = callState === 'calling';
  const connecting = callState === 'connecting';
  const videoCall = callType === 'video';

  // Call duration timer
  useEffect(() => {
    if (!connected) {
      setDurationSec(0);
      return undefined;
    }
    const timer = setInterval(() => {
      setDurationSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [connected]);

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Detect whether remoteStream has an active video track that is unmuted or producing frames.
  useEffect(() => {
    if (!remoteStream || isRemoteVideoMuted) {
      setHasRemoteVideoFrame(false);
    }
    if (!remoteStream) {
      setHasRemoteLiveTrack(false);
      setHasRemoteVideo(false);
      return undefined;
    }

    const checkVideo = () => {
      const vTracks = remoteStream.getVideoTracks();
      const liveTrack = vTracks.some((track) => track.enabled && track.readyState === 'live');
      if (!liveTrack) {
        setHasRemoteVideoFrame(false);
      }
      const unmutedOrFramed = vTracks.some(
        (track) => track.enabled && track.readyState === 'live' && (!track.muted || hasRemoteVideoFrame)
      );
      setHasRemoteLiveTrack(liveTrack);
      setHasRemoteVideo(!isRemoteVideoMuted && (unmutedOrFramed || (liveTrack && hasRemoteVideoFrame)));
    };

    checkVideo();
    remoteStream.addEventListener('addtrack', checkVideo);
    remoteStream.addEventListener('removetrack', checkVideo);

    const vTracks = remoteStream.getVideoTracks();
    vTracks.forEach((track) => {
      track.addEventListener('mute', checkVideo);
      track.addEventListener('unmute', checkVideo);
      track.addEventListener('ended', checkVideo);
    });

    return () => {
      remoteStream.removeEventListener('addtrack', checkVideo);
      remoteStream.removeEventListener('removetrack', checkVideo);
      vTracks.forEach((track) => {
        track.removeEventListener('mute', checkVideo);
        track.removeEventListener('unmute', checkVideo);
        track.removeEventListener('ended', checkVideo);
      });
    };
  }, [remoteStream, isRemoteVideoMuted, hasRemoteVideoFrame]);

  // Keep remote audio track playing reliably (never reset srcObject on video-only updates)
  const tryPlayRemoteAudio = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !audioEl.srcObject) return;
    audioEl.muted = false;
    audioEl.volume = 1;
    const playPromise = audioEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setAudioBlocked(false);
        })
        .catch(() => {
          setAudioBlocked(true);
        });
    }
  }, []);

  const syncRemoteAudioStream = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !remoteStream) return;
    const audioTracks = remoteStream
      .getAudioTracks()
      .filter((track) => track.readyState !== 'ended');
    if (audioTracks.length === 0) return;

    audioTracks.forEach((track) => {
      try {
        track.enabled = true;
      } catch (_) {}
    });

    const nextKey = audioTracks.map((track) => track.id).sort().join('|');
    if (nextKey !== lastAudioTrackKeyRef.current || !audioEl.srcObject) {
      lastAudioTrackKeyRef.current = nextKey;
      remoteAudioStreamRef.current = new MediaStream(audioTracks);
      audioEl.srcObject = remoteAudioStreamRef.current;
    }
    tryPlayRemoteAudio();
  }, [remoteStream, tryPlayRemoteAudio]);

  const attachRemoteAudio = useCallback(
    (node) => {
      remoteAudioRef.current = node;
      if (node && remoteStream) {
        syncRemoteAudioStream();
      }
    },
    [remoteStream, syncRemoteAudioStream]
  );

  useEffect(() => {
    if (!remoteStream) {
      lastAudioTrackKeyRef.current = '';
      remoteAudioStreamRef.current = null;
      setAudioBlocked(false);
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
      }
      return undefined;
    }

    syncRemoteAudioStream();
    const audioTracks = remoteStream.getAudioTracks();
    const handleAudioChange = () => syncRemoteAudioStream();
    audioTracks.forEach((track) => {
      track.addEventListener('unmute', handleAudioChange);
    });
    remoteStream.addEventListener?.('addtrack', handleAudioChange);
    return () => {
      audioTracks.forEach((track) => {
        track.removeEventListener('unmute', handleAudioChange);
      });
      remoteStream.removeEventListener?.('addtrack', handleAudioChange);
    };
  }, [remoteStream, connected, syncRemoteAudioStream]);

  // Retry audio playback on any user tap/click/keypress if the browser blocked autoplay
  useEffect(() => {
    if (!audioBlocked || callState === 'idle') return undefined;
    const unlockAudio = () => {
      tryPlayRemoteAudio();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('touchstart', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [audioBlocked, callState, tryPlayRemoteAudio]);

  const hasLocalVideo = Boolean(
    localStream &&
    localStream.getVideoTracks().some((track) => track.enabled && track.readyState === 'live') &&
    !isMutedVideo
  );
  const hasLocalVideoTrack = Boolean(
    localStream?.getVideoTracks().some((track) => track.readyState === 'live')
  );
  const showAnyVideo = videoCall || hasLocalVideo || hasRemoteVideo;

  // Attach streams to main and PiP video elements based on isSwapped.
  // Keep video muted because remote audio is played separately by the audio element.
  const handleVideoElementReady = useCallback(
    (e, isRemoteEl = false) => {
      const el = e?.currentTarget;
      if (!el) return;
      el.play().catch(() => {});
      if (isRemoteEl && el.videoWidth > 0 && el.videoHeight > 0) {
        setHasRemoteVideoFrame(true);
      }
    },
    []
  );

  useEffect(() => {
    const mainStream = isSwapped ? localStream : remoteStream;
    const pipStream = isSwapped ? remoteStream : localStream;

    if (mainVideoRef.current) {
      mainVideoRef.current.muted = true;
      mainVideoRef.current.playsInline = true;
      if (mainStream) {
        if (mainVideoRef.current.srcObject !== mainStream) {
          mainVideoRef.current.srcObject = mainStream;
        }
        mainVideoRef.current.play().catch(() => {});
      } else {
        mainVideoRef.current.srcObject = null;
      }
    }

    if (pipVideoRef.current) {
      pipVideoRef.current.muted = true;
      pipVideoRef.current.playsInline = true;
      if (pipStream) {
        if (pipVideoRef.current.srcObject !== pipStream) {
          pipVideoRef.current.srcObject = pipStream;
        }
        pipVideoRef.current.play().catch(() => {});
      } else {
        pipVideoRef.current.srcObject = null;
      }
    }
    const ensurePlaying = (el) => {
      if (!el || !el.srcObject) return;
      if (el.paused) {
        el.play().catch(() => {});
      }
    };
    ensurePlaying(mainVideoRef.current);
    ensurePlaying(pipVideoRef.current);
  }, [isSwapped, localStream, remoteStream, showAnyVideo, connected, isRemoteVideoMuted]);

  // WhatsApp-style: auto-hide header/controls during a connected video call; tap screen to show again
  useEffect(() => {
    if (!controlsVisible || !connected || !showAnyVideo) return undefined;
    const hideTimer = window.setTimeout(() => setControlsVisible(false), 5000);
    return () => window.clearTimeout(hideTimer);
  }, [controlsVisible, connected, showAnyVideo]);

  useEffect(() => {
    if (!connected || !showAnyVideo) setControlsVisible(true);
  }, [connected, showAnyVideo]);

  // Keyboard answering when call is incoming
  useEffect(() => {
    if (!incoming) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        onAccept?.();
      } else if (e.key === 'Escape' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        onEnd?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [incoming, onAccept, onEnd]);

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      setIsFullscreen(Boolean(fsEl));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (overlayRef.current) {
        if (overlayRef.current.requestFullscreen) await overlayRef.current.requestFullscreen();
        else if (overlayRef.current.webkitRequestFullscreen) overlayRef.current.webkitRequestFullscreen();
      }
    } catch (_) {}
  }, []);

  // Parent-friendly Speakerphone: combines setSinkId speaker routing + WebAudio Gain boost (1.6x loud speaker vs 0.85x earpiece)
  useEffect(() => {
    if (callState === 'idle' || !remoteStream) {
      if (speakerAudioCtxRef.current) {
        try { speakerAudioCtxRef.current.close(); } catch (_) {}
        speakerAudioCtxRef.current = null;
        speakerGainNodeRef.current = null;
        speakerSourceStreamIdRef.current = '';
      }
      return undefined;
    }

    const audioEl = remoteAudioRef.current;
    if (audioEl) {
      audioEl.volume = isSpeakerphone ? 1.0 : 0.72;
      if (typeof audioEl.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
        navigator.mediaDevices.enumerateDevices()
          .then((devices) => {
            const outputs = devices.filter((d) => d.kind === 'audiooutput' && d.deviceId);
            if (outputs.length > 1) {
              const speakerOut = outputs.find((d) => /speaker|built-in|default/i.test(d.label)) || outputs[0];
              const earOut = outputs.find((d) => /earpiece|headphone|headset|communications/i.test(d.label)) || outputs[0];
              const targetSink = isSpeakerphone ? speakerOut?.deviceId : earOut?.deviceId;
              if (targetSink) {
                audioEl.setSinkId(targetSink).catch(() => {});
              }
            }
          })
          .catch(() => {});
      }
    }

    // Optional clean WebAudio speakerphone boost when Speakerphone is ON
    const audioTracks = remoteStream.getAudioTracks().filter((tr) => tr.readyState === 'live');
    if (isSpeakerphone && audioTracks.length > 0 && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const trackKey = audioTracks.map((tr) => tr.id).join('|');
      if (AudioCtx && speakerSourceStreamIdRef.current !== trackKey) {
        try {
          if (speakerAudioCtxRef.current) {
            speakerAudioCtxRef.current.close().catch(() => {});
          }
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(new MediaStream(audioTracks));
          const gain = ctx.createGain();
          gain.gain.value = 0.55; // Additive warmth/boost on top of native <audio> without clipping
          src.connect(gain);
          gain.connect(ctx.destination);
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          speakerAudioCtxRef.current = ctx;
          speakerGainNodeRef.current = gain;
          speakerSourceStreamIdRef.current = trackKey;
        } catch (_) {}
      } else if (speakerGainNodeRef.current) {
        speakerGainNodeRef.current.gain.value = 0.55;
      }
    } else if (speakerGainNodeRef.current) {
      speakerGainNodeRef.current.gain.value = 0;
    }

    return undefined;
  }, [callState, remoteStream, isSpeakerphone]);

  useEffect(() => {
    return () => {
      if (speakerAudioCtxRef.current) {
        try { speakerAudioCtxRef.current.close(); } catch (_) {}
        speakerAudioCtxRef.current = null;
      }
    };
  }, []);

  // Live speech recognition when Subtitles (CC) are enabled -> streams captions over RTCDataChannel
  useEffect(() => {
    if (!connected || !subtitlesEnabled || isMutedAudio || !sendLiveCaption) {
      if (recognizerRef.current) {
        try { recognizerRef.current.onend = null; recognizerRef.current.stop(); } catch (_) {}
        recognizerRef.current = null;
      }
      setMyLiveTranscript('');
      return undefined;
    }

    let active = true;
    const mySpokenLang = String(currentUser?.preferredLanguage || appLang || 'en').toLowerCase();

    const startCycle = () => {
      if (!active) return;
      const rec = createSpeechRecognizer(mySpokenLang);
      if (!rec) return;
      recognizerRef.current = rec;

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalChunk += piece;
          else interim += piece;
        }
        const live = (finalChunk || interim).trim();
        if (live) {
          setMyLiveTranscript(live);
          sendLiveCaption(live, mySpokenLang, Boolean(finalChunk));
        }
      };

      rec.onerror = () => {};
      rec.onend = () => {
        if (active) {
          window.setTimeout(startCycle, 220);
        }
      };

      try {
        rec.start();
      } catch (_) {}
    };

    startCycle();
    return () => {
      active = false;
      if (recognizerRef.current) {
        try { recognizerRef.current.onend = null; recognizerRef.current.stop(); } catch (_) {}
        recognizerRef.current = null;
      }
    };
  }, [connected, subtitlesEnabled, isMutedAudio, sendLiveCaption, currentUser?.preferredLanguage, appLang]);

  // Auto-translate incoming remoteCaption into chosen language (English / Spanish / Twi)
  useEffect(() => {
    if (!remoteCaption?.text) {
      setTranslatedSubtitle(null);
      return undefined;
    }
    let cancelled = false;
    const rawText = remoteCaption.text.trim();
    const srcLang = remoteCaption.lang || 'auto';

    // Automatically show caption tray when remote speaker sends captions
    if (!subtitlesEnabled) {
      setSubtitlesEnabled(true);
    }

    if (srcLang !== 'auto' && srcLang.toLowerCase() === subtitleLang.toLowerCase()) {
      setTranslatedSubtitle({
        translatedText: rawText,
        originalText: rawText,
        targetLang: subtitleLang,
      });
      return undefined;
    }

    quickTranslate(rawText, subtitleLang, srcLang)
      .then((res) => {
        if (cancelled) return;
        const translated = res?.translatedText?.trim() || rawText;
        setTranslatedSubtitle({
          translatedText: translated,
          originalText: rawText,
          targetLang: subtitleLang,
        });
        if (speakSubtitlesAloud && remoteCaption.isFinal && translated) {
          speakText(translated, subtitleLang);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTranslatedSubtitle({
            translatedText: rawText,
            originalText: rawText,
            targetLang: subtitleLang,
          });
        }
      });

    const clearTimer = window.setTimeout(() => {
      if (!cancelled) setTranslatedSubtitle(null);
    }, 9000);

    return () => {
      cancelled = true;
      window.clearTimeout(clearTimer);
    };
  }, [remoteCaption, subtitleLang, speakSubtitlesAloud]);

  if (callState === 'idle') return null;

  const friendAvatarSrc = resolveAvatarUrl(friend?.avatarUrl, friend?.username);
  const friendDisplayName = friend?.displayName || friend?.username || 'Friend';

  const myAvatarSrc = resolveAvatarUrl(currentUser?.avatarUrl, currentUser?.username);
  const myDisplayName = currentUser?.displayName || currentUser?.username || 'You';

  // Which user is currently in the big main view
  const bigPersonAvatar = isSwapped ? myAvatarSrc : friendAvatarSrc;
  const bigPersonName = isSwapped ? myDisplayName : friendDisplayName;

  // Which user is currently in the small PiP view
  const pipPersonAvatar = isSwapped ? friendAvatarSrc : myAvatarSrc;
  const pipPersonName = isSwapped ? friendDisplayName : myDisplayName;

  const isMainVideoActive = isSwapped ? hasLocalVideo : Boolean(connected && hasRemoteVideo);
  const isPipVideoActive = isSwapped ? Boolean(connected && hasRemoteVideo) : hasLocalVideo;

  const mainVideoSubtext = (() => {
    if (connected) {
      if (!showAnyVideo) return `${formatDuration(durationSec)} • Audio Call`;
      if (isSwapped) return 'Camera is paused';
      if (hasRemoteLiveTrack && !isRemoteVideoMuted) return 'Connecting camera...';
      return 'Camera is paused';
    }
    if (connecting) return 'Connecting call...';
    if (calling) return isRinging ? 'Ringing...' : 'Calling...';
    if (incoming) return showAnyVideo ? 'Incoming Gio Video Call...' : 'Incoming Gio Audio Call...';
    return 'Connecting...';
  })();

  // Check if main video is displaying local front camera to apply mirroring
  const isMainLocalFront = isSwapped && facingMode === 'user';
  const isPipLocalFront = !isSwapped && facingMode === 'user';

  const qualityLevel = connectionFailed
    ? 'failed'
    : networkStats?.quality || 'good';

  const qualityLabel =
    qualityLevel === 'failed'
      ? 'Connection Failed'
      : qualityLevel === 'reconnecting'
      ? 'Reconnecting...'
      : qualityLevel === 'weak'
      ? 'Weak Signal'
      : qualityLevel === 'excellent'
      ? 'HD Signal'
      : 'Good Signal';

  return (
    <div
      ref={overlayRef}
      className={`messenger-call-overlay wa-call ${showAnyVideo ? 'video-mode' : 'voice-mode'} state-${callState} ${controlsVisible ? '' : 'wa-controls-hidden'}`}
    >
      {/* Remote Audio Track */}
      <audio
        ref={attachRemoteAudio}
        autoPlay
        playsInline
        onLoadedMetadata={tryPlayRemoteAudio}
        onCanPlay={tryPlayRemoteAudio}
      />

      {/* 1. Ambient Blurred Backdrop */}
      <div
        className="messenger-call-ambient-backdrop"
        style={friendAvatarSrc ? { backgroundImage: `url(${friendAvatarSrc})` } : undefined}
      />

      {/* 2. Messenger Top Header: Call Type Badge, Peer Name, Status, Signal Quality & Quick Utilities */}
      <header className="messenger-call-top-bar">
        <div className="messenger-top-info">
          <div className="wa-call-top-badges-row">
            <div className="messenger-call-badge">
              <i className="fa-solid fa-lock" />
              <span>End-to-end encrypted</span>
            </div>

            {/* Connection Quality & Transport Badge */}
            {(connected || connecting || callStatus === 'reconnecting' || callStatus === 'failed') && (
              <div
                className={`wa-call-quality-pill quality-${qualityLevel}`}
                title={
                  networkStats?.rttMs != null
                    ? `${qualityLabel} • ${networkStats.rttMs}ms${networkStats.transportMode === 'relay' ? ' • TURN Relay' : ''}`
                    : qualityLabel
                }
              >
                <span className="wa-signal-bars" aria-hidden="true">
                  <i className="bar b1" />
                  <i className="bar b2" />
                  <i className="bar b3" />
                </span>
                <span>{qualityLabel}</span>
                {lowDataMode && <span className="wa-lowdata-chip">Low Data</span>}
              </div>
            )}

            {/* Full-Screen Toggle Button */}
            <button
              type="button"
              className="wa-top-utility-btn"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit full screen' : 'Full-screen call'}
              aria-label={isFullscreen ? 'Exit full screen' : 'Full-screen call'}
            >
              <i className={`fa-solid ${isFullscreen ? 'fa-compress' : 'fa-expand'}`} />
            </button>
          </div>

          <h2 className="messenger-call-peer-name">{friendDisplayName}</h2>

          <span className="messenger-call-status-pill">
            {callStatus === 'failed' ? (
              <span className="wa-status-failed">
                <i className="fa-solid fa-triangle-exclamation" /> Call Disconnected
              </span>
            ) : callStatus === 'reconnecting' ? (
              <span className="wa-status-reconnecting">
                <i className="fa-solid fa-arrows-rotate fa-spin" /> Reconnecting... ({formatDuration(durationSec)})
              </span>
            ) : connected ? (
              <>
                <span className="messenger-live-dot" />
                <span>{formatDuration(durationSec)}</span>
              </>
            ) : calling ? (
              <span>{t(isRinging ? 'ringing' : 'calling')}...</span>
            ) : incoming ? (
              <span>{showAnyVideo ? 'Incoming Video Call...' : 'Incoming Audio Call...'}</span>
            ) : (
              <span>Connecting...</span>
            )}
          </span>
        </div>
      </header>

      {/* 3. Main Center Viewport: Full-Screen Video OR Facebook Messenger Avatar Card */}
      <div className="messenger-main-viewport" onClick={() => connected && showAnyVideo && setControlsVisible((prev) => !prev)}>
        {showAnyVideo && (
          <video
            ref={mainVideoRef}
            className={`messenger-main-video ${isMainVideoActive ? 'is-visible' : 'is-hidden'} ${isMainLocalFront ? 'is-mirrored' : ''}`}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => handleVideoElementReady(e, !isSwapped)}
            onLoadedData={(e) => handleVideoElementReady(e, !isSwapped)}
            onCanPlay={(e) => handleVideoElementReady(e, !isSwapped)}
            onPlaying={(e) => handleVideoElementReady(e, !isSwapped)}
            onResize={(e) => handleVideoElementReady(e, !isSwapped)}
          />
        )}

        {/* When video is paused/off or in audio mode: Show Messenger Glowing Profile Card */}
        {(!showAnyVideo || !isMainVideoActive) && (
          <div className="messenger-big-photo-card">
            <div className="messenger-big-avatar-wrapper">
              {bigPersonAvatar ? (
                <img
                  src={bigPersonAvatar}
                  alt={bigPersonName}
                  className="messenger-big-avatar-img"
                  onError={(e) => handleAvatarError(e, bigPersonName)}
                />
              ) : (
                <div className="messenger-big-avatar-fallback">
                  {getInitials(bigPersonName)}
                </div>
              )}
              {/* Facebook Messenger Pulsing Audio Wave Rings */}
              <span className={`messenger-pulse-ring ring-1 ${connected ? 'connected-glow' : ''}`} />
              <span className={`messenger-pulse-ring ring-2 ${connected ? 'connected-glow' : ''}`} />
            </div>

            <h3 className="messenger-photo-name">{bigPersonName}</h3>
            <p className="messenger-photo-subtext">{mainVideoSubtext}</p>
          </div>
        )}

        {/* 4. Small Picture-in-Picture (PiP) Window (Top or Bottom Corner Floating Card — Live Dual View) */}
        {showAnyVideo && (
          <div
            className={`messenger-pip-container corner-${pipCorner}`}
            onClick={(e) => {
              e.stopPropagation();
              setIsSwapped((prev) => !prev);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setIsSwapped((prev) => !prev);
              }
            }}
            title="Tap to swap view"
            aria-label={`Swap video views. ${isSwapped ? 'Your video is main.' : `${friendDisplayName}'s video is main.`}`}
            role="button"
            tabIndex={0}
          >
            <video
              ref={pipVideoRef}
              className={`messenger-pip-video ${isPipVideoActive ? 'is-visible' : 'is-hidden'} ${isPipLocalFront ? 'is-mirrored' : ''}`}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => handleVideoElementReady(e, isSwapped)}
              onLoadedData={(e) => handleVideoElementReady(e, isSwapped)}
              onCanPlay={(e) => handleVideoElementReady(e, isSwapped)}
              onPlaying={(e) => handleVideoElementReady(e, isSwapped)}
              onResize={(e) => handleVideoElementReady(e, isSwapped)}
            />

            {!isPipVideoActive && (
              <div className="messenger-pip-placeholder">
                {pipPersonAvatar ? (
                  <img
                    src={pipPersonAvatar}
                    alt={pipPersonName}
                    className="messenger-pip-avatar"
                    onError={(e) => handleAvatarError(e, pipPersonName)}
                  />
                ) : (
                  <div className="messenger-pip-initial">
                    {getInitials(pipPersonName)}
                  </div>
                )}
                <span className="messenger-pip-cam-off-icon">
                  <i className="fa-solid fa-video-slash" />
                </span>
              </div>
            )}

            <button
              type="button"
              className="messenger-pip-corner-btn"
              onClick={(e) => {
                e.stopPropagation();
                setPipCorner((prev) =>
                  prev.startsWith('top') ? 'bottom-right' : 'top-right'
                );
              }}
              title={pipCorner.startsWith('top') ? 'Move to bottom corner' : 'Move to top corner'}
              aria-label={pipCorner.startsWith('top') ? 'Move mini video to bottom corner' : 'Move mini video to top corner'}
            >
              <i className={`fa-solid ${pipCorner.startsWith('top') ? 'fa-arrow-down' : 'fa-arrow-up'}`} />
            </button>

            <div className="messenger-pip-swap-badge">
              <i className="fa-solid fa-arrows-rotate" />
              <span>{isSwapped ? friendDisplayName.split(' ')[0] : 'You'}</span>
            </div>
          </div>
        )}
      </div>

      {autoVoiceProtected && connected && (
        <div className="wa-voice-priority-banner">
          <i className="fa-solid fa-shield-heart" />
          <span>Weak internet: Camera paused automatically so your voice stays clear.</span>
        </div>
      )}

      {error && (
        <div className="messenger-call-error-toast">
          <span>{error}</span>
          {(connectionFailed || callStatus === 'reconnecting') && retryReconnect && (
            <button type="button" className="wa-retry-call-btn" onClick={retryReconnect}>
              <i className="fa-solid fa-rotate-right" /> Retry Now
            </button>
          )}
        </div>
      )}

      {/* Live Translated Subtitles Overlay (English / Español / Twi) */}
      {subtitlesEnabled && connected && (
        <div className="wa-live-subtitles-tray" onClick={(e) => e.stopPropagation()}>
          <div className="wa-subtitles-toolbar">
            <span className="wa-subtitles-title">
              <i className="fa-solid fa-closed-captioning" /> Live Subtitles:
            </span>
            <div className="wa-subtitles-lang-pills">
              {SUBTITLE_LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  className={`wa-sub-lang-btn ${subtitleLang === lang.code ? 'active' : ''}`}
                  onClick={() => setSubtitleLang(lang.code)}
                >
                  <span>{lang.flag}</span>
                  <span>{lang.label}</span>
                </button>
              ))}
              <button
                type="button"
                className={`wa-sub-lang-btn ${speakSubtitlesAloud ? 'active' : ''}`}
                onClick={() => setSpeakSubtitlesAloud((prev) => !prev)}
                title="Speak translated speech aloud"
              >
                <i className={`fa-solid ${speakSubtitlesAloud ? 'fa-volume-high' : 'fa-volume-xmark'}`} />
              </button>
            </div>
          </div>

          {translatedSubtitle?.translatedText ? (
            <div className="wa-subtitle-line remote-line">
              <strong>{friendDisplayName.split(' ')[0]}:</strong>{' '}
              <span className="wa-subtitle-translated">{translatedSubtitle.translatedText}</span>
              {translatedSubtitle.originalText &&
                translatedSubtitle.originalText.toLowerCase() !== translatedSubtitle.translatedText.toLowerCase() && (
                  <small className="wa-subtitle-original">({translatedSubtitle.originalText})</small>
                )}
            </div>
          ) : myLiveTranscript ? (
            <div className="wa-subtitle-line my-line">
              <strong>You:</strong> <span>{myLiveTranscript}</span>
            </div>
          ) : (
            <div className="wa-subtitle-placeholder">
              Listening... Speak naturally for live {SUBTITLE_LANGUAGES.find((l) => l.code === subtitleLang)?.name || 'translated'} captions.
            </div>
          )}
        </div>
      )}

      {audioBlocked && (
        <button
          type="button"
          className="messenger-audio-unlock-btn"
          onClick={tryPlayRemoteAudio}
        >
          <i className="fa-solid fa-volume-high" />
          <span>Tap to Enable Sound</span>
        </button>
      )}

      {/* 5. Floating Bottom Control Dock (Facebook Messenger Style) */}
      <footer className="messenger-call-bottom-dock">
        {incoming ? (
          <div className="messenger-incoming-actions">
            <button
              type="button"
              className="messenger-ctrl-btn btn-accept-call pulse-accept"
              onClick={onAccept}
              title={`${t('accept')} (Enter / Space)`}
              aria-label={t('accept')}
              autoFocus
            >
              <i className={`fa-solid ${showAnyVideo ? 'fa-video' : 'fa-phone'}`} />
              <span className="btn-label">{t('accept')}</span>
            </button>

            <button
              type="button"
              className="messenger-ctrl-btn btn-decline-call"
              onClick={onEnd}
              title={`${t('decline')} (Esc)`}
              aria-label={t('decline')}
            >
              <i className="fa-solid fa-phone-slash" />
              <span className="btn-label">{t('decline')}</span>
            </button>
          </div>
        ) : (
          <div className="messenger-active-controls">
            {/* Speakerphone Button (Parent-friendly clear audio boost) */}
            <button
              type="button"
              className={`messenger-ctrl-btn ${isSpeakerphone ? 'is-speaker-on' : ''}`}
              onClick={() => setIsSpeakerphone((prev) => !prev)}
              title={isSpeakerphone ? 'Speakerphone On (Tap for Earpiece)' : 'Turn Speakerphone On'}
              aria-label="Toggle speakerphone"
            >
              <i className={`fa-solid ${isSpeakerphone ? 'fa-volume-high' : 'fa-volume-low'}`} />
              <span className="btn-hint">{isSpeakerphone ? 'Speaker' : 'Earpiece'}</span>
            </button>

            {/* Audio Mute Button */}
            {toggleMuteAudio && (
              <button
                type="button"
                className={`messenger-ctrl-btn ${isMutedAudio ? 'is-muted' : ''}`}
                onClick={toggleMuteAudio}
                title={isMutedAudio ? t('unmute') : t('mute')}
                aria-label={isMutedAudio ? t('unmute') : t('mute')}
              >
                <i className={`fa-solid ${isMutedAudio ? 'fa-microphone-slash' : 'fa-microphone'}`} />
                <span className="btn-hint">{isMutedAudio ? 'Unmute' : 'Mute'}</span>
              </button>
            )}

            {/* Video Camera Toggle (Available in BOTH audio & video calls) */}
            {toggleMuteVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn ${isMutedVideo || !hasLocalVideo ? 'is-muted' : ''}`}
                onClick={toggleMuteVideo}
                title={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
                aria-label={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
              >
                <i className={`fa-solid ${hasLocalVideo && !isMutedVideo ? 'fa-video' : 'fa-video-slash'}`} />
                <span className="btn-hint">{hasLocalVideo && !isMutedVideo ? 'Camera' : 'Cam Off'}</span>
              </button>
            )}

            {/* Flip / Switch Camera Button (Front / Back switch) */}
            {switchCamera && hasLocalVideoTrack && (
              <button
                type="button"
                className="messenger-ctrl-btn btn-flip"
                onClick={switchCamera}
                title={t('switchCamera')}
                aria-label={t('switchCamera')}
              >
                <i className="fa-solid fa-camera-rotate" />
                <span className="btn-hint">Flip</span>
              </button>
            )}

            {/* Low-Internet Data Saver Mode */}
            {toggleLowDataMode && (
              <button
                type="button"
                className={`messenger-ctrl-btn ${lowDataMode ? 'is-lowdata-on' : ''}`}
                onClick={toggleLowDataMode}
                title={lowDataMode ? 'Low-Internet Mode ON (Audio priority & reduced video data)' : 'Enable Low-Internet Mode for weak networks'}
                aria-label="Toggle low-internet mode"
              >
                <i className="fa-solid fa-gauge-simple" />
                <span className="btn-hint">{lowDataMode ? 'Low Data' : 'HD Mode'}</span>
              </button>
            )}

            {/* Live Translated Subtitles (EN / ES / Twi) */}
            {connected && (
              <button
                type="button"
                className={`messenger-ctrl-btn ${subtitlesEnabled ? 'is-subtitles-on' : ''}`}
                onClick={() => setSubtitlesEnabled((prev) => !prev)}
                title="Live Translated Subtitles (English, Spanish, Twi)"
                aria-label="Toggle live translated subtitles"
              >
                <i className="fa-solid fa-closed-captioning" />
                <span className="btn-hint">Captions</span>
              </button>
            )}

            {/* End Call Button (Big Red Hangup) */}
            <button
              type="button"
              className="messenger-ctrl-btn btn-hangup-call"
              onClick={onEnd}
              title={t('endCall')}
              aria-label={t('endCall')}
            >
              <i className="fa-solid fa-phone-slash" />
              <span className="btn-hint">End</span>
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
