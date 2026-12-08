import { useEffect, useRef, useState, useCallback } from 'react';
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
  isRemoteVideoMuted = false,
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
  const [pipCorner, setPipCorner] = useState('top-right'); // 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasRemoteLiveTrack, setHasRemoteLiveTrack] = useState(false);
  const [hasRemoteVideoFrame, setHasRemoteVideoFrame] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);

  const remoteAudioRef = useRef(null);
  const remoteAudioStreamRef = useRef(null);
  const lastAudioTrackKeyRef = useRef('');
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

  return (
    <div className={`messenger-call-overlay wa-call ${showAnyVideo ? 'video-mode' : 'voice-mode'} state-${callState} ${controlsVisible ? '' : 'wa-controls-hidden'}`}>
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

      {/* 2. Messenger Top Header: Call Type Badge, Peer Name, Status */}
      <header className="messenger-call-top-bar">
        <div className="messenger-top-info">
          <div className="messenger-call-badge">
            <i className="fa-solid fa-lock" />
            <span>End-to-end encrypted</span>
          </div>

          <h2 className="messenger-call-peer-name">{friendDisplayName}</h2>

          <span className="messenger-call-status-pill">
            {connected ? (
              <>
                <span className="messenger-live-dot" />
                <span>{formatDuration(durationSec)}</span>
              </>
            ) : calling ? (
              <span>{t(isRinging ? 'ringing' : 'calling')}...</span>
            ) : incoming ? (
              <span>{showAnyVideo ? 'Incoming Video Call...' : 'Incoming Audio Call...'}</span>
            ) : connecting ? (
              <span>Connecting...</span>
            ) : (
              <span>Connecting call...</span>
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

      {error && <div className="messenger-call-error-toast">{error}</div>}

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
                <span className="btn-hint">{isMutedAudio ? 'Muted' : 'Mute'}</span>
              </button>
            )}

            {/* Video Camera Toggle (Available in BOTH audio & video calls, like Facebook Messenger) */}
            {toggleMuteVideo && (
              <button
                type="button"
                className={`messenger-ctrl-btn ${isMutedVideo || !hasLocalVideo ? 'is-muted' : ''}`}
                onClick={toggleMuteVideo}
                title={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
                aria-label={hasLocalVideo && !isMutedVideo ? t('turnCameraOff') : t('turnCameraOn')}
              >
                <i className={`fa-solid ${hasLocalVideo && !isMutedVideo ? 'fa-video' : 'fa-video-slash'}`} />
                <span className="btn-hint">{hasLocalVideo && !isMutedVideo ? 'Cam Off' : 'Cam On'}</span>
              </button>
            )}

            {/* Flip / Switch Camera Button (Front / Back switch with zero dark screen) */}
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

            {/* Swap View Button (Swaps PiP and Main video without reload) */}
            {showAnyVideo && (
              <button
                type="button"
                className="messenger-ctrl-btn btn-swap"
                onClick={() => setIsSwapped((prev) => !prev)}
                title="Swap video views"
                aria-label="Swap video views"
              >
                <i className="fa-solid fa-arrows-rotate" />
                <span className="btn-hint">Swap</span>
              </button>
            )}

            {/* End Call Button (Big Red Messenger Hangup) */}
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
