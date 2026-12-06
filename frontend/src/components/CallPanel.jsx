import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { resolveAvatarUrl, handleAvatarError, getInitials } from '../utils/avatarUrl';

export default function CallPanel({
  callState,
  callType,
  isRinging,
  localStream,
  remoteStream,
  error,
  friend,
  currentUser,
  isMutedAudio = false,
  isMutedVideo = false,
  remoteVideoEnabled = true,
  facingMode = 'user',
  toggleMuteAudio,
  toggleMuteVideo,
  switchCamera,
  onAccept,
  onEnd,
}) {
  const { t } = useLanguage();
  const [durationSec, setDurationSec] = useState(0);
  const [isSwapped, setIsSwapped] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [videoEffect, setVideoEffect] = useState('none'); // 'none' | 'bright' | 'warm'
  const [showReactionsBar, setShowReactionsBar] = useState(false);
  const [floatingReaction, setFloatingReaction] = useState(null);
  const [pipCorner, setPipCorner] = useState('top-right'); // 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'

  const remoteAudioRef = useRef(null);
  const mainVideoRef = useRef(null);
  const pipVideoRef = useRef(null);
  const miniVideoRef = useRef(null);
  const dragStartRef = useRef(null);

  const connected = callState === 'connected';
  const incoming = callState === 'incoming';
  const calling = callState === 'calling';
  const connecting = callState === 'connecting';
  const videoCall = callType === 'video';

  // Reset UI overlay states when call returns to idle
  useEffect(() => {
    if (callState === 'idle') {
      setIsSwapped(false);
      setIsMinimized(false);
      setControlsHidden(false);
      setShowReactionsBar(false);
      setFloatingReaction(null);
      setDurationSec(0);
    }
  }, [callState]);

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

  // Detect live video track in remoteStream immediately (don't hide on initial WebRTC mute blip)
  useEffect(() => {
    if (!remoteStream) {
      setHasRemoteVideo(false);
      return undefined;
    }

    const checkVideo = () => {
      const vTracks = remoteStream.getVideoTracks();
      const liveTrack = vTracks.some((track) => track.enabled !== false && track.readyState === 'live');
      setHasRemoteVideo(liveTrack && remoteVideoEnabled !== false);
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
  }, [remoteStream, remoteVideoEnabled]);

  const attachRemoteAudio = useCallback(
    (node) => {
      remoteAudioRef.current = node;
      if (node && remoteStream) {
        node.muted = isSpeakerMuted;
        if (node.srcObject !== remoteStream) {
          node.srcObject = remoteStream;
        }
        node.play().catch(() => {});
      }
    },
    [remoteStream, isSpeakerMuted]
  );

  useEffect(() => {
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.muted = isSpeakerMuted;
      if (remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [remoteStream, isSpeakerMuted]);

  const hasLocalVideo = Boolean(
    localStream &&
    localStream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live') &&
    !isMutedVideo
  );
  const hasLocalVideoTrack = Boolean(
    localStream?.getVideoTracks().some((track) => track.readyState === 'live')
  );
  const showAnyVideo = videoCall || hasLocalVideo || hasRemoteVideo;

  // WhatsApp rule: show remote camera full-screen whenever live; while waiting/connecting, show your own camera full-screen!
  const remoteIsReadyOnScreen = Boolean(hasRemoteVideo && remoteStream);
  const showingLocalAsMain = !remoteIsReadyOnScreen ? hasLocalVideo : isSwapped;

  const mainStream = showingLocalAsMain ? localStream : remoteStream;
  const pipStream = remoteIsReadyOnScreen ? (isSwapped ? remoteStream : localStream) : null;

  const isMainVideoActive = showingLocalAsMain ? hasLocalVideo : remoteIsReadyOnScreen;
  const isPipVideoActive = Boolean(
    remoteIsReadyOnScreen && (isSwapped ? remoteIsReadyOnScreen : hasLocalVideo)
  );

  // Attach streams cleanly to main, PiP, and minimized video elements
  useEffect(() => {
    const bindVideo = (el, stream) => {
      if (!el) return;
      el.muted = true;
      el.playsInline = true;
      if (stream) {
        if (el.srcObject !== stream) {
          el.srcObject = stream;
        }
        el.play().catch(() => {});
      } else {
        el.srcObject = null;
      }
    };

    bindVideo(mainVideoRef.current, isMinimized ? null : mainStream);
    bindVideo(pipVideoRef.current, isMinimized ? null : pipStream);
    bindVideo(miniVideoRef.current, isMinimized ? (remoteIsReadyOnScreen ? remoteStream : localStream) : null);
  }, [mainStream, pipStream, localStream, remoteStream, isMinimized, remoteIsReadyOnScreen, showAnyVideo, callState]);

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

  if (callState === 'idle') return null;

  const friendAvatarSrc = resolveAvatarUrl(friend?.avatarUrl, friend?.username);
  const friendDisplayName = friend?.displayName || friend?.username || 'Friend';
  const myAvatarSrc = resolveAvatarUrl(currentUser?.avatarUrl, currentUser?.username);
  const myDisplayName = currentUser?.displayName || currentUser?.username || 'You';

  const bigPersonAvatar = showingLocalAsMain ? myAvatarSrc : friendAvatarSrc;
  const bigPersonName = showingLocalAsMain ? myDisplayName : friendDisplayName;

  const pipPersonAvatar = isSwapped ? friendAvatarSrc : myAvatarSrc;
  const pipPersonName = isSwapped ? friendDisplayName : myDisplayName;

  const isMainLocalFront = showingLocalAsMain && facingMode === 'user';
  const isPipLocalFront = !isSwapped && facingMode === 'user';

  const statusText = connected
    ? formatDuration(durationSec)
    : calling
    ? (isRinging ? 'Ringing...' : 'Calling...')
    : incoming
    ? (videoCall ? 'WhatsApp-style Video Call' : 'Incoming Voice Call')
    : 'Connecting...';

  const handleToggleControls = () => {
    if (connected && showAnyVideo && !incoming) {
      setControlsHidden((prev) => !prev);
      setShowReactionsBar(false);
    }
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

    // Normal tap: swap main and PiP camera
    if (remoteIsReadyOnScreen) {
      setIsSwapped((prev) => !prev);
    }
  };

  // Minimized WhatsApp Floating Mini-Video Pill (stay on call while checking chat!)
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
        {showAnyVideo && (remoteIsReadyOnScreen || hasLocalVideo) ? (
          <video
            ref={miniVideoRef}
            className={`wa-call-minimized-video ${!remoteIsReadyOnScreen && facingMode === 'user' ? 'is-mirrored' : ''}`}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => e.target.play().catch(() => {})}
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
      className={`messenger-call-overlay whatsapp-call-overlay ${showAnyVideo ? 'video-mode' : 'voice-mode'} state-${callState} ${controlsHidden ? 'hud-hidden' : ''}`}
    >
      {/* Remote Audio Track */}
      <audio
        ref={attachRemoteAudio}
        autoPlay
        playsInline
        onLoadedMetadata={(e) => e.target.play().catch(() => {})}
      />

      {/* 1. Ambient Blurred Backdrop (visible in voice mode or paused camera) */}
      <div
        className="messenger-call-ambient-backdrop whatsapp-call-ambient-backdrop"
        style={friendAvatarSrc ? { backgroundImage: `url(${friendAvatarSrc})` } : undefined}
      />

      {/* 2. WhatsApp Call Top Bar (Minimize | End-to-End Encrypted + Peer Name + Timer | Effects) */}
      <header className="messenger-call-top-bar whatsapp-call-top-bar">
        <button
          type="button"
          className="wa-call-top-icon-btn"
          onClick={(e) => {
            e.stopPropagation();
            setIsMinimized(true);
          }}
          title="Minimize call to mini window"
          aria-label="Minimize call"
        >
          <i className="fa-solid fa-chevron-down" />
        </button>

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
        </div>

        {showAnyVideo ? (
          <button
            type="button"
            className={`wa-call-top-icon-btn ${videoEffect !== 'none' ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              handleCycleVideoEffect();
            }}
            title={`Video lighting effect (${videoEffect})`}
            aria-label="Toggle video lighting effect"
          >
            <i className="fa-solid fa-wand-magic-sparkles" />
          </button>
        ) : (
          <div style={{ width: '40px' }} />
        )}
      </header>

      {/* 3. Main Center Viewport: Full-Screen Camera Video OR Clean WhatsApp Avatar Card */}
      <div className="messenger-main-viewport whatsapp-main-viewport" onClick={handleToggleControls}>
        {showAnyVideo && (
          <video
            ref={mainVideoRef}
            className={`messenger-main-video whatsapp-main-video ${isMainVideoActive ? 'is-visible' : 'is-hidden'} ${isMainLocalFront ? 'is-mirrored' : ''} effect-${videoEffect}`}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => e.target.play().catch(() => {})}
            onPlaying={() => {
              if (!remoteIsReadyOnScreen && remoteStream?.getVideoTracks().some((t) => t.readyState === 'live')) {
                setHasRemoteVideo(true);
              }
            }}
          />
        )}

        {/* Show WhatsApp-style centered avatar card ONLY when main camera is paused/voice-only */}
        {(!showAnyVideo || !isMainVideoActive) && (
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

            {!videoCall ? (
              <p className="messenger-photo-subtext whatsapp-photo-subtext">
                {connected ? `${formatDuration(durationSec)} · Voice Call` : statusText}
              </p>
            ) : (
              <p className="messenger-photo-subtext whatsapp-photo-subtext">
                {connected && !remoteVideoEnabled
                  ? `${friendDisplayName}'s camera is off`
                  : connected
                  ? 'Video connected'
                  : statusText}
              </p>
            )}
          </div>
        )}

        {/* Floating WhatsApp Emoji Reaction Burst */}
        {floatingReaction && (
          <div key={floatingReaction.id} className="wa-call-floating-reaction">
            {floatingReaction.emoji}
          </div>
        )}

        {/* 4. Floating Corner Self / Friend PiP Window (Only shown once remote camera is active!) */}
        {showAnyVideo && remoteIsReadyOnScreen && (
          <div
            className={`messenger-pip-container whatsapp-pip-container pip-${pipCorner}`}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={handlePipPointerDown}
            onMouseUp={handlePipPointerUp}
            onTouchStart={handlePipPointerDown}
            onTouchEnd={handlePipPointerUp}
            title="Tap to swap · Drag corner"
            aria-label="Swap video views"
            role="button"
            tabIndex={0}
          >
            <video
              ref={pipVideoRef}
              className={`messenger-pip-video whatsapp-pip-video ${isPipVideoActive ? 'is-visible' : 'is-hidden'} ${isPipLocalFront ? 'is-mirrored' : ''} effect-${videoEffect}`}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => e.target.play().catch(() => {})}
            />

            {!isPipVideoActive && (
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
                  <i className="fa-solid fa-video-slash" />
                </span>
              </div>
            )}

            <div className="messenger-pip-swap-badge whatsapp-pip-swap-badge">
              <i className="fa-solid fa-arrows-rotate" />
            </div>
          </div>
        )}
      </div>

      {error && <div className="messenger-call-error-toast whatsapp-call-error-toast">{error}</div>}

      {/* Floating Quick Call Reactions Tray */}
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

      {/* 5. Centered Floating WhatsApp Bottom Control Dock */}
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
            {/* Speaker On/Off */}
            <button
              type="button"
              className={`messenger-ctrl-btn whatsapp-ctrl-btn ${!isSpeakerMuted ? 'wa-active-pill' : 'is-muted'}`}
              onClick={() => setIsSpeakerMuted((prev) => !prev)}
              title={isSpeakerMuted ? 'Turn speaker on' : 'Mute call speaker'}
              aria-label={isSpeakerMuted ? 'Turn speaker on' : 'Mute call speaker'}
            >
              <i className={`fa-solid ${isSpeakerMuted ? 'fa-volume-xmark' : 'fa-volume-high'}`} />
              <span className="btn-hint">Speaker</span>
            </button>

            {/* Camera Video On/Off */}
            {toggleMuteVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn whatsapp-ctrl-btn ${isMutedVideo || !hasLocalVideo ? 'is-muted' : ''}`}
                onClick={toggleMuteVideo}
                title={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
                aria-label={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
              >
                <i className={`fa-solid ${hasLocalVideo && !isMutedVideo ? 'fa-video' : 'fa-video-slash'}`} />
                <span className="btn-hint">Video</span>
              </button>
            )}

            {/* Flip Front/Back Camera */}
            {switchCamera && hasLocalVideoTrack && (
              <button
                type="button"
                className="messenger-ctrl-btn whatsapp-ctrl-btn btn-flip"
                onClick={switchCamera}
                title={t('switchCamera')}
                aria-label={t('switchCamera')}
              >
                <i className="fa-solid fa-camera-rotate" />
                <span className="btn-hint">Flip</span>
              </button>
            )}

            {/* Mute Microphone */}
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

            {/* WhatsApp Quick Reactions / Swap */}
            <button
              type="button"
              className={`messenger-ctrl-btn whatsapp-ctrl-btn ${showReactionsBar ? 'wa-active-pill' : ''}`}
              onClick={() => setShowReactionsBar((prev) => !prev)}
              title="Send call reaction"
              aria-label="Send call reaction"
            >
              <i className="fa-regular fa-face-smile" />
              <span className="btn-hint">React</span>
            </button>

            {/* WhatsApp End Call Button */}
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
