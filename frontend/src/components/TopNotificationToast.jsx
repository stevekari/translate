import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';

function playNotificationChime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.12);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(880, now + 0.08);
    osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.25);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now + 0.08);
    osc1.stop(now + 0.4);
    osc2.stop(now + 0.4);

    if (navigator.vibrate) {
      navigator.vibrate([40, 60, 40]);
    }
  } catch (_) {}
}

function isPersistentMobileAlert(notif) {
  if (!notif || typeof window === 'undefined') return false;
  const isMobile = window.innerWidth <= 768;
  if (!isMobile) return false;
  return (
    notif.type === 'NEW_MESSAGE' ||
    notif.type === 'FRIEND_REQUEST' ||
    notif.type === 'FRIEND_ACCEPT'
  );
}

export default function TopNotificationToast() {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeNotif, setActiveNotif] = useState(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isPinnedOnMobile, setIsPinnedOnMobile] = useState(false);
  const timerRef = useRef(null);

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsLeaving(true);
    setTimeout(() => {
      setActiveNotif(null);
      setIsLeaving(false);
      setIsPinnedOnMobile(false);
    }, 240);
  }, []);

  useEffect(() => {
    const handleNotification = (e) => {
      const notif = e?.detail;
      if (!notif) return;

      if (!notif.silent) {
        playNotificationChime();
      }

      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const shouldPin = isPersistentMobileAlert(notif);
      setIsLeaving(false);
      setIsPinnedOnMobile(shouldPin);
      setActiveNotif(notif);

      // Keep Friend Request & Message alerts pinned in the middle top on mobile until tapped or closed
      if (!shouldPin) {
        timerRef.current = setTimeout(() => {
          dismissToast();
        }, 6000);
      }
    };

    window.addEventListener('giochat-notification', handleNotification);
    return () => {
      window.removeEventListener('giochat-notification', handleNotification);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [dismissToast]);

  // Clear pinned banner automatically once the user opens the target chat or /friends screen
  useEffect(() => {
    if (!activeNotif) return;
    if (
      activeNotif.type === 'NEW_MESSAGE' &&
      activeNotif.conversationId &&
      location.pathname === `/chat/${activeNotif.conversationId}`
    ) {
      setActiveNotif(null);
      setIsLeaving(false);
      setIsPinnedOnMobile(false);
    } else if (
      (activeNotif.type === 'FRIEND_REQUEST' || activeNotif.type === 'FRIEND_ACCEPT') &&
      location.pathname === '/friends'
    ) {
      setActiveNotif(null);
      setIsLeaving(false);
      setIsPinnedOnMobile(false);
    }
  }, [location.pathname, activeNotif]);

  // Auto-hide transient discovery/new-user banner off the screen as soon as user scrolls/browses
  useEffect(() => {
    if (!activeNotif || activeNotif.type !== 'NEW_USER_REGISTERED') return undefined;
    const startY = window.scrollY || 0;
    const onBrowseScroll = () => {
      if (Math.abs((window.scrollY || 0) - startY) > 65) {
        dismissToast();
      }
    };
    window.addEventListener('scroll', onBrowseScroll, { passive: true });
    return () => window.removeEventListener('scroll', onBrowseScroll);
  }, [activeNotif, dismissToast]);

  if (!activeNotif) return null;

  const getBadgeInfo = () => {
    if (activeNotif.type === 'BIRTHDAY_REMINDER' || activeNotif.type === 'BIRTHDAY_WISH') {
      const isReceivedWish = activeNotif.type === 'BIRTHDAY_WISH';
      return {
        icon: 'fa-solid fa-cake-candles',
        label: isReceivedWish ? 'Birthday Wish' : 'Birthday Today',
        actionLabel: isReceivedWish ? 'Say Thanks' : 'Send Wish',
        color: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.2)',
        cardClass: '',
      };
    }
    if (activeNotif.type === 'NEW_MESSAGE') {
      const countExtra =
        activeNotif.unreadTotal && activeNotif.unreadTotal > 1
          ? ` (${activeNotif.unreadTotal})`
          : '';
      return {
        icon: 'fa-solid fa-comment-dots',
        label: `Message${countExtra}`,
        actionLabel: 'Reply',
        color: '#22c55e',
        bg: 'rgba(34, 197, 94, 0.18)',
        cardClass: 'is-new-message',
      };
    }
    if (activeNotif.type === 'NEW_USER_REGISTERED') {
      return {
        icon: 'fa-solid fa-user-plus',
        label: 'New on GioStex',
        actionLabel: 'View Profile',
        color: '#1d9bf0',
        bg: 'rgba(29, 155, 240, 0.2)',
        cardClass: 'is-friend-request',
      };
    }
    if (activeNotif.type === 'FRIEND_REQUEST') {
      return {
        icon: 'fa-solid fa-user-plus',
        label: 'Friend Request',
        actionLabel: 'Open',
        color: '#1877f2',
        bg: 'rgba(24, 119, 242, 0.2)',
        cardClass: 'is-friend-request',
      };
    }
    if (activeNotif.type === 'FRIEND_ACCEPT') {
      return {
        icon: 'fa-solid fa-user-check',
        label: 'Accepted',
        actionLabel: 'Chat',
        color: '#22c55e',
        bg: 'rgba(34, 197, 94, 0.2)',
        cardClass: 'is-friend-request',
      };
    }
    if (activeNotif.type === 'POST_LIKE') {
      return {
        icon: 'fa-solid fa-heart',
        label: 'Liked post',
        actionLabel: 'View',
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.2)',
        cardClass: '',
      };
    }
    if (activeNotif.type === 'COMMENT_LIKE') {
      return {
        icon: 'fa-solid fa-heart',
        label: 'Liked comment',
        actionLabel: 'View',
        color: '#f43f5e',
        bg: 'rgba(244, 63, 94, 0.2)',
        cardClass: '',
      };
    }
    if (activeNotif.type === 'POST_COMMENT') {
      return {
        icon: 'fa-solid fa-comment-dots',
        label: 'Comment',
        actionLabel: 'View',
        color: '#eab308',
        bg: 'rgba(234, 179, 8, 0.2)',
        cardClass: '',
      };
    }
    return {
      icon: 'fa-solid fa-bell',
      label: 'Alert',
      actionLabel: 'View',
      color: '#eab308',
      bg: 'rgba(234, 179, 8, 0.2)',
      cardClass: '',
    };
  };

  const badge = getBadgeInfo();
  const displaySender = activeNotif.senderName || activeNotif.senderUsername || 'GioStex';
  const avatarSrc = resolveAvatarUrl(activeNotif.senderAvatarUrl, displaySender);

  const handleToastClick = () => {
    const targetNotif = activeNotif;
    dismissToast();
    if (targetNotif.type === 'NEW_USER_REGISTERED') {
      const profilePayload = targetNotif.userProfile || {
        id: targetNotif.senderId,
        username: targetNotif.senderUsername,
        displayName: targetNotif.senderName,
        avatarUrl: targetNotif.senderAvatarUrl,
      };
      if (profilePayload?.id) {
        window.dispatchEvent(
          new CustomEvent('giochat-open-user-profile', { detail: { user: profilePayload } })
        );
      } else {
        navigate('/friends?tab=discover');
      }
      return;
    }
    if (targetNotif.type === 'NEW_MESSAGE' && targetNotif.conversationId) {
      navigate(`/chat/${targetNotif.conversationId}`, {
        state: targetNotif.friend ? { friend: targetNotif.friend } : undefined,
      });
    } else if (
      targetNotif.type === 'FRIEND_ACCEPT' &&
      targetNotif.conversationId
    ) {
      navigate(`/chat/${targetNotif.conversationId}`);
    } else if (targetNotif.type === 'FRIEND_REQUEST') {
      navigate('/friends');
    } else {
      navigate('/home');
    }
  };

  return (
    <div
      className={`top-notification-container ${isLeaving ? 'leaving' : 'entering'}`}
      role="status"
      aria-live="polite"
    >
      <div
        className={`top-notification-card ${badge.cardClass}`}
        onClick={handleToastClick}
      >
        <div className="notif-avatar-wrapper">
          <img
            src={avatarSrc}
            alt={displaySender}
            onError={(e) => handleAvatarError(e, displaySender)}
          />
          <span className="notif-badge-icon" style={{ backgroundColor: badge.color }}>
            <i className={badge.icon} />
          </span>
        </div>

        <div className="notif-content-wrapper">
          <div className="notif-header-row">
            <span className="notif-sender-name">{displaySender}</span>
            <span
              className="notif-badge-tag"
              style={{ color: badge.color, backgroundColor: badge.bg }}
            >
              {badge.label}
            </span>
          </div>
          <p className="notif-message-text">{activeNotif.message}</p>
          {activeNotif.snippet && (
            <p className="notif-snippet-text">&ldquo;{activeNotif.snippet}&rdquo;</p>
          )}
        </div>

        <div className="notif-actions-wrapper" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="notif-view-btn"
            onClick={handleToastClick}
          >
            <span>{badge.actionLabel}</span>
          </button>
          <button
            type="button"
            className="notif-close-btn"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            title="Dismiss"
          >
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        {!isPinnedOnMobile && <div className="notif-progress-bar" />}
      </div>
    </div>
  );
}
