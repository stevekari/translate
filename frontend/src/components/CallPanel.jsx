import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { resolveAvatarUrl, handleAvatarError, getInitials } from '../utils/avatarUrl';

function applyMobileVideoAttrs(el) {
  if (!el) return;
  el.defaultMuted = true;
  el.muted = true;
  el.playsInline = true;
  el.setAttribute('muted', '');
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
  el.setAttribute('autoplay', '');
}

export default function CallPanel({
  callState,
  callType,
  isRinging,
  localStream,
  remoteStream,
  remoteMediaVersion = 0,
  error,
  friend,
  currentUser,
  isMutedAudio = false,
  isMutedVideo = false,
  remoteVideoEnabled = true,
  facingMode = 'user',
  isFlippingCamera = false,
  iceState = 'new',
  hasTurn = true,
  toggleMuteAudio,
  toggleMuteVideo,
  switchCamera,
  onRetryIce,
  onAccept,
  onEnd,
}) {
  const { t } = useLanguage();
  const [durationSec, setDurationSec] = useState(0);
  const [viewMode, setViewMode] = useState('pip'); // 'pip' (Receiver Big + Caller Top Corner) | 'dual' (50/50 Dual View)
  const [videoFit, setVideoFit] = useState('cover'); // 'cover' | 'contain'
  const [isSwapped, setIsSwapped] = useState(false); // false => Receiver in Big/Primary, Caller in Top Corner/Secondary
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [remoteHasFrames, setRemoteHasFrames] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [videoEffect, setVideoEffect] = useState('none'); // 'none' | 'bright' | 'warm'
  const [showReactionsBar, setShowReactionsBar] = useState(false);
  const [floatingReaction, setFloatingReaction] = useState(null);
  const [pipCorner, setPipCorner] = useState('top-right');
  const [showSlowIceHint, setShowSlowIceHint] = useState(false);

  const remoteAudioRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const miniVideoRef = useRef(null);
  const dragStartRef = useRef(null);

  const connected = callState === 'connected';
  const incoming = callState === 'incoming';
  const calling = callState === 'calling';
  const videoCall = callType === 'video';

  useEffect(() => {
    if (callState === 'idle') {
      setViewMode('pip');
      setVideoFit('cover');
      setIsSwapped(false);
      setIsMinimized(false);
      setControlsHidden(false);
      setShowReactionsBar(false);
      setFloatingReaction(null);
      setDurationSec(0);
      setShowSlowIceHint(false);
      setRemoteHasFrames(false);
    }
  }, [callState]);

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

  useEffect(() => {
    if (
      callState === 'connecting' ||
      iceState === 'checking' ||
      iceState === 'disconnected' ||
      iceState === 'failed' ||
      (connected && videoCall && !remoteHasFrames)
    ) {
      const timer = window.setTimeout(() => setShowSlowIceHint(true), 5000);
      return () => window.clearTimeout(timer);
    }
    setShowSlowIceHint(false);
    return undefined;
  }, [callState, iceState, connected, videoCall, remoteHasFrames]);

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Detect live video track in remoteStream & re-evaluate when remoteMediaVersion changes
  useEffect(() => {
    if (!remoteStream) {
      setHasRemoteVideo(false);
      setRemoteHasFrames(false);
      return undefined;
    }

    const checkVideo = () => {
      const vTracks = remoteStream.getVideoTracks();
      const liveTrack = vTracks.some((track) => track.enabled !== false && track.readyState === 'live');
      const enabled = liveTrack && remoteVideoEnabled !== false;
      setHasRemoteVideo(enabled);
      if (!enabled) {
        setRemoteHasFrames(false);
      } else if (remoteVideoRef.current && (remoteVideoRef.current.videoWidth > 0 || remoteVideoRef.current.readyState >= 2)) {
        setRemoteHasFrames(true);
      }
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
  }, [remoteStream, remoteMediaVersion, remoteVideoEnabled]);

  const attachRemoteAudio = useCallback(
    (node) => {
      remoteAudioRef.current = node;
      if (node && remoteStream) {
        node.muted = isSpeakerMuted;
        node.playsInline = true;
        if (node.srcObject !== remoteStream) {
          node.srcObject = remoteStream;
        }
        node.play().catch(() => {});
      }
    },
    [remoteStream, remoteMediaVersion, isSpeakerMuted]
  );

  useEffect(() => {
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.muted = isSpeakerMuted;
      if (remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [remoteStream, remoteMediaVersion, isSpeakerMuted]);

  const hasLocalVideo = Boolean(
    localStream &&
    localStream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live') &&
    !isMutedVideo
  );
  const showAnyVideo = videoCall || hasLocalVideo || hasRemoteVideo;

  const remoteTrackReady = Boolean(hasRemoteVideo && remoteStream);
  const remoteVideoVisible = Boolean(remoteTrackReady && remoteHasFrames);

  // Allocation rules matching Facebook & WhatsApp video calls:
  // - By default (!isSwapped): Receiver ALWAYS owns the Big/Primary camera; Caller ALWAYS owns the Top-Right Corner small camera (even while connecting!).
  // - When isSwapped === true: Caller owns Big/Primary; Receiver moves to Top-Right Corner small camera.
  const mainSlotRole = isSwapped ? 'local' : 'remote';
  const pipSlotRole = isSwapped ? 'remote' : 'local';

  const isDualMode = showAnyVideo && viewMode === 'dual' && !incoming;

  const remoteSlotClass = isDualMode
    ? (!isSwapped ? 'wa-slot-dual-a' : 'wa-slot-dual-b')
    : (mainSlotRole === 'remote' ? 'wa-slot-main' : `wa-slot-pip pip-${pipCorner}`);

  const localSlotClass = !hasLocalVideo
    ? 'wa-slot-hidden'
    : isDualMode
    ? (!isSwapped ? 'wa-slot-dual-b' : 'wa-slot-dual-a')
    : (mainSlotRole === 'local' ? 'wa-slot-main' : `wa-slot-pip pip-${pipCorner}`);

  const isMainVideoShowing = mainSlotRole === 'remote' ? remoteVideoVisible : hasLocalVideo;
  const showPipFrame = !isDualMode && !incoming && showAnyVideo;
  const isPipVideoShowing = pipSlotRole === 'local' ? hasLocalVideo : remoteVideoVisible;

  // Bind dedicated video elements with mobile-safe attributes and avoid srcObject churn
  useEffect(() => {
    const bindEl = (el, stream) => {
      if (!el) return;
      applyMobileVideoAttrs(el);
      if (stream) {
        if (el.srcObject !== stream) {
          el.srcObject = stream;
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      } else {
        el.srcObject = null;
      }
    };

    bindEl(remoteVideoRef.current, isMinimized ? null : remoteStream);
    bindEl(localVideoRef.current, isMinimized ? null : localStream);
    bindEl(miniVideoRef.current, isMinimized ? (remoteVideoVisible ? remoteStream : localStream) : null);
  }, [remoteStream, remoteMediaVersion, localStream, isMinimized, remoteVideoVisible, showAnyVideo, callState, viewMode]);

  // Monitor remote video element every 150ms until real video frames are decoding so it never stays hidden at opacity 0
  useEffect(() => {
    if (!remoteTrackReady || remoteHasFrames || isMinimized) return undefined;
    const intervalId = window.setInterval(() => {
      const el = remoteVideoRef.current;
      if (!el) return;
      applyMobileVideoAttrs(el);
      if (el.paused) {
        el.play().catch(() => {});
      }
      const hasLive = remoteStream?.getVideoTracks().some((t) => t.enabled !== false && t.readyState === 'live');
      if (hasLive && (el.videoWidth > 0 || el.readyState >= 2)) {
        setHasRemoteVideo(true);
        setRemoteHasFrames(true);
      }
    }, 150);
    return () => window.clearInterval(intervalId);
  }, [remoteTrackReady, remoteHasFrames, isMinimized, remoteStream]);

  // Resume playback automatically if user returns from background / lock screen on mobile
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        remoteVideoRef.current?.play?.().catch(() => {});
        localVideoRef.current?.play?.().catch(() => {});
        remoteAudioRef.current?.play?.().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Keep call controls always accessible so anyone can easily tap End/Flip/Dual like WhatsApp
  // (No keyboard auto-decline or auto-hidden controls that trap the user)

  if (callState === 'idle') return null;

  const friendAvatarSrc = resolveAvatarUrl(friend?.avatarUrl, friend?.username);
  const friendDisplayName = friend?.displayName || friend?.username || 'Friend';
  const myAvatarSrc = resolveAvatarUrl(currentUser?.avatarUrl, currentUser?.username);
  const myDisplayName = currentUser?.displayName || currentUser?.username || 'You';

  const bigPersonAvatar = mainSlotRole === 'local' ? myAvatarSrc : friendAvatarSrc;
  const bigPersonName = mainSlotRole === 'local' ? myDisplayName : friendDisplayName;

  const pipPersonAvatar = pipSlotRole === 'local' ? myAvatarSrc : friendAvatarSrc;
  const pipPersonName = pipSlotRole === 'local' ? myDisplayName : friendDisplayName;

  const paneAPerson = !isSwapped
    ? { role: 'remote', name: friendDisplayName, avatar: friendAvatarSrc, hasVideo: remoteVideoVisible }
    : { role: 'local', name: `${myDisplayName} (You)`, avatar: myAvatarSrc, hasVideo: hasLocalVideo };

  const paneBPerson = !isSwapped
    ? { role: 'local', name: `${myDisplayName} (You)`, avatar: myAvatarSrc, hasVideo: hasLocalVideo }
    : { role: 'remote', name: friendDisplayName, avatar: friendAvatarSrc, hasVideo: remoteVideoVisible };

  const statusText = connected
    ? formatDuration(durationSec)
    : calling
    ? (isRinging ? 'Ringing...' : 'Calling...')
    : incoming
    ? (videoCall ? 'Incoming Video Call...' : 'Incoming Audio Call...')
    : 'Connecting...';

  const handleToggleControls = () => {
    // Nudge muted <video> + <audio> playback on tap; keep End & controls always visible for effortless use
    remoteVideoRef.current?.play?.().catch(() => {});
    localVideoRef.current?.play?.().catch(() => {});
    remoteAudioRef.current?.play?.().catch(() => {});
    setShowReactionsBar(false);
  };

  const handleTriggerReaction = (emoji) => {
    setFloatingReaction({ id: Date.now(), emoji });
    setShowReactionsBar(false);
    window.setTimeout(() => {
      setFloatingReaction((curr) => (curr && Date.now() - curr.id >= 1800 ? null : curr));
    }, 1900);
  };

  const handleCycleVideoEffect = () => {
    setVideoEffect((prev) => (prev === 'none' ? 'bright' : prev === 'bright' ? 'warm' : 'none'));
  };

  const handleSwapViews = (e) => {
    if (e) e.stopPropagation();
    setIsSwapped((prev) => !prev);
  };

  const handlePipPointerDown = (e) => {
    dragStartRef.current = {
      x: e.clientX ?? e.touches?.[0]?.clientX ?? 0,
      y: e.clientY ?? e.touches?.[0]?.clientY ?? 0,
    };
  };

  const handlePipPointerUp = (e) => {
    if (!dragStartRef.current) return;
    const endX = e.clientX ?? e.changedTouches?.[0]?.clientX ?? dragStartRef.current.x;
    const endY = e.clientY ?? e.changedTouches?.[0]?.clientY ?? dragStartRef.current.y;
    const dx = endX - dragStartRef.current.x;
    const dy = endY - dragStartRef.current.y;
    dragStartRef.current = null;

    if (Math.hypot(dx, dy) > 34) {
      const vw = window.innerWidth || 380;
      const vh = window.innerHeight || 720;
      const isRight = endX >= vw / 2;
      const isBottom = endY >= vh / 2;
      setPipCorner(`${isBottom ? 'bottom' : 'top'}-${isRight ? 'right' : 'left'}`);
      return;
    }

    setIsSwapped((prev) => !prev);
  };

  const markRemoteFrameReady = (videoEl) => {
    if (remoteStream && remoteVideoEnabled !== false) {
      const hasLive = remoteStream.getVideoTracks().some((track) => track.enabled !== false && track.readyState === 'live');
      if (hasLive && (!videoEl || videoEl.videoWidth > 0 || videoEl.readyState >= 2)) {
        setHasRemoteVideo(true);
        setRemoteHasFrames(true);
      }
    }
  };

  if (isMinimized) {
    const miniContent = (
      <div
        className="wa-call-minimized-pip"
        onClick={() => setIsMinimized(false)}
        role="button"
        tabIndex={0}
        aria-label="Return to full screen call"
      >
        <audio
          ref={attachRemoteAudio}
          autoPlay
          playsInline
          onLoadedMetadata={(e) => e.target.play().catch(() => {})}
        />
        {showAnyVideo && (remoteVideoVisible || hasLocalVideo) ? (
          <video
            ref={miniVideoRef}
            className={`wa-call-minimized-video ${!remoteVideoVisible && facingMode === 'user' ? 'is-mirrored' : ''}`}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => e.target.play().catch(() => {})}
            onCanPlay={(e) => e.target.play().catch(() => {})}
          />
        ) : (
          <div className="wa-call-minimized-avatar">
            <img
              src={friendAvatarSrc}
              alt={friendDisplayName}
              onError={(e) => handleAvatarError(e, friendDisplayName)}
            />
          </div>
        )}
        <div className="wa-call-minimized-overlay">
          <span className="wa-call-minimized-name">{friendDisplayName}</span>
          <span className="wa-call-minimized-time">
            <span className="wa-mini-dot" /> {connected ? formatDuration(durationSec) : statusText}
          </span>
        </div>
        <button
          type="button"
          className="wa-call-minimized-end"
          onClick={(e) => {
            e.stopPropagation();
            onEnd?.();
          }}
          aria-label="End call"
          title="End call"
        >
          <i className="fa-solid fa-phone-slash" />
        </button>
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(miniContent, document.body) : miniContent;
  }

  const overlayContent = (
    <div
      className={`messenger-call-overlay whatsapp-call-overlay ${showAnyVideo ? 'video-mode' : 'voice-mode'} state-${callState} ${controlsHidden ? 'hud-hidden' : ''} ${isDualMode ? 'is-dual-view' : ''}`}
    >
      <audio
        ref={attachRemoteAudio}
        autoPlay
        playsInline
        onLoadedMetadata={(e) => e.target.play().catch(() => {})}
      />

      <div
        className="messenger-call-ambient-backdrop whatsapp-call-ambient-backdrop"
        style={friendAvatarSrc ? { backgroundImage: `url(${friendAvatarSrc})` } : undefined}
      />

      {/* Top WhatsApp / Facebook Style Header */}
      <header className="messenger-call-top-bar whatsapp-call-top-bar">
        <div className="wa-call-top-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="wa-call-top-icon-btn"
            onClick={() => setIsMinimized(true)}
            title="Minimize call"
            aria-label="Minimize call"
          >
            <i className="fa-solid fa-chevron-down" />
          </button>

          {showAnyVideo && !incoming && (
            <button
              type="button"
              className={`wa-call-top-icon-btn ${isSpeakerMuted ? 'active' : ''}`}
              onClick={() => setIsSpeakerMuted((prev) => !prev)}
              title={isSpeakerMuted ? 'Turn speaker on' : 'Mute speaker'}
              aria-label={isSpeakerMuted ? 'Turn speaker on' : 'Mute speaker'}
            >
              <i className={`fa-solid ${isSpeakerMuted ? 'fa-volume-xmark' : 'fa-volume-high'}`} />
            </button>
          )}
        </div>

        <div className="messenger-top-info whatsapp-top-info">
          <div className="whatsapp-encrypted-pill">
            <i className="fa-solid fa-lock" />
            <span>End-to-end encrypted</span>
          </div>

          <h2 className="messenger-call-peer-name whatsapp-call-peer-name">{friendDisplayName}</h2>

          <span className="messenger-call-status-pill whatsapp-call-status-pill">
            {connected && <span className="whatsapp-live-dot" />}
            <span>{statusText}</span>
          </span>

          {showSlowIceHint && !remoteVideoVisible && onRetryIce && (
            <>
              <button
                type="button"
                className="wa-retry-video-pill"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetryIce();
                  setShowSlowIceHint(false);
                }}
              >
                <i className="fa-solid fa-rotate" /> Retry Video Connection
              </button>
              {!hasTurn && (
                <span style={{ fontSize: '0.72rem', color: 'rgba(255, 224, 130, 0.92)', maxWidth: '280px', lineHeight: 1.3 }}>
                  Cross-network TURN relay is not configured on the server yet
                </span>
              )}
            </>
          )}
        </div>

        {showAnyVideo && !incoming ? (
          <div className="wa-call-top-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={`wa-call-top-icon-btn ${videoFit === 'contain' ? 'active' : ''}`}
              onClick={() => setVideoFit((prev) => (prev === 'cover' ? 'contain' : 'cover'))}
              title={videoFit === 'contain' ? 'Fill screen' : 'See full camera'}
              aria-label="Toggle full frame or fill zoom"
            >
              <i className={`fa-solid ${videoFit === 'contain' ? 'fa-compress' : 'fa-expand'}`} />
            </button>

            <button
              type="button"
              className={`wa-call-top-icon-btn ${videoEffect !== 'none' ? 'active' : ''}`}
              onClick={handleCycleVideoEffect}
              title={`Brightness filter (${videoEffect})`}
              aria-label="Toggle brightness filter"
            >
              <i className="fa-solid fa-wand-magic-sparkles" />
            </button>
          </div>
        ) : (
          <div style={{ width: '40px' }} />
        )}
      </header>

      {/* Main Viewport: Keeps the exact two video decoders mounted cleanly in PiP OR Dual Split mode */}
      <div
        className={`messenger-main-viewport whatsapp-main-viewport ${isDualMode ? 'mode-dual' : 'mode-pip'}`}
        onClick={handleToggleControls}
      >
        {/* Dual-View Background/Fallback Tiles & Corner Badges */}
        {isDualMode && (
          <>
            <div
              className="wa-dual-pane pane-a"
              onClick={handleSwapViews}
              role="button"
              tabIndex={0}
              title="Tap to swap views"
            >
              {!paneAPerson.hasVideo && (
                <div className="wa-dual-avatar-fallback">
                  {paneAPerson.avatar ? (
                    <img
                      src={paneAPerson.avatar}
                      alt={paneAPerson.name}
                      onError={(e) => handleAvatarError(e, paneAPerson.name)}
                    />
                  ) : (
                    <div className="wa-dual-avatar-initials">{getInitials(paneAPerson.name)}</div>
                  )}
                  <span className="wa-dual-avatar-status">
                    {paneAPerson.role === 'remote'
                      ? (connected && !remoteVideoEnabled
                        ? 'Camera paused'
                        : connected
                        ? 'Waiting for video...'
                        : statusText)
                      : 'Your camera is off'}
                  </span>
                </div>
              )}
              <div className="wa-dual-name-badge">
                <span className={`wa-dual-dot ${paneAPerson.hasVideo ? 'live' : ''}`} />
                <span>{paneAPerson.name}</span>
              </div>
            </div>

            <div
              className="wa-dual-pane pane-b"
              onClick={handleSwapViews}
              role="button"
              tabIndex={0}
              title="Tap to swap views"
            >
              {!paneBPerson.hasVideo && (
                <div className="wa-dual-avatar-fallback">
                  {paneBPerson.avatar ? (
                    <img
                      src={paneBPerson.avatar}
                      alt={paneBPerson.name}
                      onError={(e) => handleAvatarError(e, paneBPerson.name)}
                    />
                  ) : (
                    <div className="wa-dual-avatar-initials">{getInitials(paneBPerson.name)}</div>
                  )}
                  <span className="wa-dual-avatar-status">
                    {paneBPerson.role === 'remote'
                      ? (connected && !remoteVideoEnabled
                        ? 'Camera paused'
                        : connected
                        ? 'Waiting for video...'
                        : statusText)
                      : 'Your camera is off'}
                  </span>
                </div>
              )}
              <div className="wa-dual-name-badge">
                <span className={`wa-dual-dot ${paneBPerson.hasVideo ? 'live' : ''}`} />
                <span>{paneBPerson.name}</span>
              </div>
            </div>

            <button
              type="button"
              className="wa-dual-swap-seam-btn"
              onClick={handleSwapViews}
              title="Swap Top & Bottom / Left & Right"
              aria-label="Swap callers in Dual View"
            >
              <i className="fa-solid fa-arrows-rotate" />
              <span>Swap</span>
            </button>
          </>
        )}

        {/* Remote Person Video Element (permanently mounted with mobile autoplay attributes) */}
        <video
          ref={remoteVideoRef}
          className={`whatsapp-stream-video ${remoteStream ? remoteSlotClass : 'wa-slot-hidden'} fit-${videoFit} effect-${videoEffect} ${remoteStream && !remoteVideoVisible ? 'awaiting-first-frame' : ''}`}
          autoPlay
          playsInline
          muted
            onPointerDown={!isDualMode && mainSlotRole !== 'remote' ? handlePipPointerDown : undefined}
            onPointerUp={!isDualMode && mainSlotRole !== 'remote' ? handlePipPointerUp : undefined}
            onClick={(e) => {
              e.target?.play?.().catch(() => {});
              if (isDualMode) {
                e.stopPropagation();
                setIsSwapped((prev) => !prev);
              } else if (mainSlotRole !== 'remote') {
                e.stopPropagation();
              }
            }}
          onLoadedMetadata={(e) => {
            applyMobileVideoAttrs(e.target);
            e.target.play().catch(() => {});
            markRemoteFrameReady(e.target);
          }}
          onLoadedData={(e) => markRemoteFrameReady(e.target)}
          onCanPlay={(e) => {
            e.target.play().catch(() => {});
            markRemoteFrameReady(e.target);
          }}
          onPlaying={(e) => markRemoteFrameReady(e.target)}
          onResize={(e) => markRemoteFrameReady(e.target)}
        />

        {/* Local Self-Camera Video Element (permanently mounted so switcher/upgrades never drop frames) */}
        <video
          ref={localVideoRef}
          className={`whatsapp-stream-video ${facingMode === 'user' ? 'is-mirrored' : ''} ${localStream ? localSlotClass : 'wa-slot-hidden'} fit-${localSlotClass.includes('wa-slot-pip') ? 'cover' : videoFit} effect-${videoEffect}`}
          autoPlay
          playsInline
          muted
            onPointerDown={!isDualMode && mainSlotRole !== 'local' ? handlePipPointerDown : undefined}
            onPointerUp={!isDualMode && mainSlotRole !== 'local' ? handlePipPointerUp : undefined}
            onClick={(e) => {
              e.target?.play?.().catch(() => {});
              if (isDualMode) {
                e.stopPropagation();
                setIsSwapped((prev) => !prev);
              } else if (mainSlotRole !== 'local') {
                e.stopPropagation();
              }
            }}
          onLoadedMetadata={(e) => {
            applyMobileVideoAttrs(e.target);
            e.target.play().catch(() => {});
          }}
          onCanPlay={(e) => e.target.play().catch(() => {})}
        />

        {/* Big Stage Avatar Card when NOT in Dual View and Main Camera doesn't have live frames yet */}
        {!isDualMode && (!showAnyVideo || !isMainVideoShowing) && (
          <div className="messenger-big-photo-card whatsapp-big-photo-card">
            <div className="messenger-big-avatar-wrapper whatsapp-big-avatar-wrapper">
              {bigPersonAvatar ? (
                <img
                  src={bigPersonAvatar}
                  alt={bigPersonName}
                  className="messenger-big-avatar-img whatsapp-big-avatar-img"
                  onError={(e) => handleAvatarError(e, bigPersonName)}
                />
              ) : (
                <div className="messenger-big-avatar-fallback whatsapp-big-avatar-fallback">
                  {getInitials(bigPersonName)}
                </div>
              )}
              <span className={`messenger-pulse-ring whatsapp-pulse-ring ring-1 ${connected ? 'connected-glow' : ''}`} />
              <span className={`messenger-pulse-ring whatsapp-pulse-ring ring-2 ${connected ? 'connected-glow' : ''}`} />
            </div>

            <h3 className="whatsapp-photo-name">{bigPersonName}</h3>

            <p className="messenger-photo-subtext whatsapp-photo-subtext">
              {!videoCall
                ? (connected ? `${formatDuration(durationSec)} · Voice Call` : statusText)
                : mainSlotRole === 'local'
                ? 'Your camera is turned off'
                : (connected && !remoteVideoEnabled
                  ? `${friendDisplayName}'s camera is paused`
                  : connected
                  ? 'Waiting for remote camera...'
                  : statusText)}
            </p>
          </div>
        )}

        {/* Corner PiP Placeholder Card if the Corner Person's camera is off/not streaming yet */}
        {showPipFrame && !isPipVideoShowing && (
          <div
            className={`messenger-pip-container whatsapp-pip-container pip-${pipCorner}`}
            onClick={handleSwapViews}
            role="button"
            tabIndex={0}
            title="Tap to swap camera views"
          >
            <div className="messenger-pip-placeholder whatsapp-pip-placeholder">
              {pipPersonAvatar ? (
                <img
                  src={pipPersonAvatar}
                  alt={pipPersonName}
                  className="messenger-pip-avatar whatsapp-pip-avatar"
                  onError={(e) => handleAvatarError(e, pipPersonName)}
                />
              ) : (
                <div className="messenger-pip-initial whatsapp-pip-initial">
                  {getInitials(pipPersonName)}
                </div>
              )}
              <span className="messenger-pip-cam-off-icon whatsapp-pip-cam-off-icon">
                <i className={`fa-solid ${pipSlotRole === 'local' && isMutedVideo ? 'fa-video-slash' : 'fa-user'}`} />
              </span>
            </div>
          </div>
        )}

        {/* Clear "Swap" label badge anchored at bottom-center of the Small Corner Camera */}
        {showPipFrame && (
          <button
            type="button"
            className={`wa-pip-swap-fab pip-${pipCorner}`}
            onClick={handleSwapViews}
            title="Swap small corner & big screen"
            aria-label="Swap camera view"
          >
            <i className="fa-solid fa-arrows-rotate" />
            <span>Swap</span>
          </button>
        )}

        {floatingReaction && (
          <div key={floatingReaction.id} className="wa-call-floating-reaction">
            {floatingReaction.emoji}
          </div>
        )}
      </div>

      {error && <div className="messenger-call-error-toast whatsapp-call-error-toast">{error}</div>}

      {showReactionsBar && !incoming && (
        <div className="wa-call-reactions-tray" onClick={(e) => e.stopPropagation()}>
          {['👍', '❤️', '😂', '😮', '👏', '🔥'].map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="wa-call-reaction-btn"
              onClick={() => handleTriggerReaction(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Centered WhatsApp & Facebook Bottom Control Dock */}
      <footer className="messenger-call-bottom-dock whatsapp-call-bottom-dock" onClick={(e) => e.stopPropagation()}>
        {incoming ? (
          <div className="messenger-incoming-actions whatsapp-incoming-actions">
            <button
              type="button"
              className="messenger-ctrl-btn whatsapp-ctrl-btn btn-decline-call"
              onClick={onEnd}
              title={`${t('decline')} (Esc)`}
              aria-label={t('decline')}
            >
              <i className="fa-solid fa-phone-slash" />
              <span className="btn-label">{t('decline')}</span>
            </button>

            <button
              type="button"
              className="messenger-ctrl-btn whatsapp-ctrl-btn wa-btn-accept-green pulse-accept"
              onClick={onAccept}
              title={`${t('accept')} (Enter / Space)`}
              aria-label={t('accept')}
              autoFocus
            >
              <i className={`fa-solid ${videoCall ? 'fa-video' : 'fa-phone'}`} />
              <span className="btn-label">{t('accept')}</span>
            </button>
          </div>
        ) : (
          <div className="messenger-active-controls whatsapp-active-controls">
            {!showAnyVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn whatsapp-ctrl-btn ${!isSpeakerMuted ? 'wa-active-pill' : 'is-muted'}`}
                onClick={() => setIsSpeakerMuted((prev) => !prev)}
                title={isSpeakerMuted ? 'Turn speaker on' : 'Mute speaker'}
                aria-label={isSpeakerMuted ? 'Turn speaker on' : 'Mute speaker'}
              >
                <i className={`fa-solid ${isSpeakerMuted ? 'fa-volume-xmark' : 'fa-volume-high'}`} />
                <span className="btn-hint">Speaker</span>
              </button>
            )}

            {/* Flip Front <-> Back Camera */}
            {switchCamera && showAnyVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn whatsapp-ctrl-btn btn-flip ${facingMode === 'environment' ? 'wa-active-pill' : ''}`}
                onClick={switchCamera}
                disabled={isFlippingCamera || isMutedVideo || !hasLocalVideo}
                title={facingMode === 'environment' ? 'Switch to Front Camera' : 'Flip to Back Camera'}
                aria-label="Flip Camera"
              >
                <i className={`fa-solid ${isFlippingCamera ? 'fa-spinner fa-spin' : 'fa-camera-rotate'}`} />
                <span className="btn-hint">{facingMode === 'environment' ? 'Back' : 'Flip'}</span>
              </button>
            )}

            {toggleMuteVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn whatsapp-ctrl-btn ${isMutedVideo || !hasLocalVideo ? 'is-muted' : ''}`}
                onClick={toggleMuteVideo}
                title={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
                aria-label={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
              >
                <i className={`fa-solid ${hasLocalVideo && !isMutedVideo ? 'fa-video' : 'fa-video-slash'}`} />
                <span className="btn-hint">{hasLocalVideo && !isMutedVideo ? 'Cam' : 'Cam Off'}</span>
              </button>
            )}

            {/* Dual View (Split 50/50) <-> Corner PiP Toggle */}
            {showAnyVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn whatsapp-ctrl-btn ${viewMode === 'dual' ? 'wa-active-pill' : ''}`}
                onClick={() => setViewMode((prev) => (prev === 'dual' ? 'pip' : 'dual'))}
                title={viewMode === 'dual' ? 'Big Screen + Corner View' : '50/50 Dual View'}
                aria-label={viewMode === 'dual' ? 'Corner View' : 'Dual View'}
              >
                <i className={`fa-solid ${viewMode === 'dual' ? 'fa-clone' : 'fa-table-columns'}`} />
                <span className="btn-hint">{viewMode === 'dual' ? 'PiP' : 'Dual'}</span>
              </button>
            )}

            {toggleMuteAudio && (
              <button
                type="button"
                className={`messenger-ctrl-btn whatsapp-ctrl-btn ${isMutedAudio ? 'is-muted' : ''}`}
                onClick={toggleMuteAudio}
                title={isMutedAudio ? t('unmute') : t('mute')}
                aria-label={isMutedAudio ? t('unmute') : t('mute')}
              >
                <i className={`fa-solid ${isMutedAudio ? 'fa-microphone-slash' : 'fa-microphone'}`} />
                <span className="btn-hint">{isMutedAudio ? 'Muted' : 'Mute'}</span>
              </button>
            )}

            <button
              type="button"
              className="messenger-ctrl-btn whatsapp-ctrl-btn btn-hangup-call"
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

  return typeof document !== 'undefined' ? createPortal(overlayContent, document.body) : overlayContent;
}
