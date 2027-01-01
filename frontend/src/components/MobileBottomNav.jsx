import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../hooks/useAuth';

export default function MobileBottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { user } = useAuth();
  const conversations = useSelector((state) => state.chat?.conversations || {});
  const [navHidden, setNavHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const lastScrollYRef = useRef(0);

  const { totalChatAlerts, firstUnreadConv, hasPendingRequests } = useMemo(() => {
    const myId = user?.userId || user?.id;
    let unreadSum = 0;
    let pendingCount = 0;
    let firstUnread = null;

    Object.values(conversations).forEach((c) => {
      if (c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) !== String(myId)) {
        pendingCount += 1;
      } else if (c.status !== 'PENDING') {
        const u = Number(c.unread || 0);
        unreadSum += u;
        if (u > 0 && !firstUnread) firstUnread = c;
      }
    });

    return {
      totalChatAlerts: unreadSum + pendingCount,
      firstUnreadConv: firstUnread,
      hasPendingRequests: pendingCount > 0,
    };
  }, [conversations, user]);

  useEffect(() => {
    const handleMenuState = (e) => {
      setMenuOpen(Boolean(e?.detail?.isOpen));
    };
    window.addEventListener('mobile-menu-state-changed', handleMenuState);
    return () => window.removeEventListener('mobile-menu-state-changed', handleMenuState);
  }, []);

  const isHomeActive = location.pathname === '/home' || location.pathname === '/feed';
  const isFriendsActive = location.pathname === '/friends';
  const isChatOpen = location.pathname.startsWith('/chat/');
  const isSettingsActive = location.pathname === '/settings';

  useEffect(() => {
    setNavHidden(false);
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
  }, [location.pathname]);

  useEffect(() => {
    if (isChatOpen) return undefined;

    const handleScroll = (event) => {
      const target = event?.target;
      let currentY = window.scrollY || document.documentElement.scrollTop || 0;
      if (target && target !== document && target !== window && target !== document.documentElement) {
        if (typeof target.scrollTop === 'number' && target.scrollHeight > target.clientHeight + 20) {
          currentY = target.scrollTop;
        } else {
          return;
        }
      }

      const prevY = lastScrollYRef.current;
      const delta = currentY - prevY;
      if (Math.abs(delta) < 8) return;

      if (currentY <= 24) {
        setNavHidden(false);
      } else if (delta > 0) {
        setNavHidden(true);
      } else {
        setNavHidden(false);
      }
      lastScrollYRef.current = Math.max(0, currentY);
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', handleScroll, { capture: true });
  }, [isChatOpen]);

  if (isChatOpen) {
    return null;
  }

  const handlePlusClick = () => {
    if (!user?.birthDate) {
      navigate('/settings?tab=birthday');
      return;
    }
    if (!isHomeActive) {
      navigate('/home');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('open-create-reel'));
      }, 220);
    } else {
      window.dispatchEvent(new CustomEvent('open-create-reel'));
    }
  };

  const handleMessagesClick = () => {
    if (firstUnreadConv?.conversationId) {
      navigate(`/chat/${firstUnreadConv.conversationId}`, {
        state: firstUnreadConv.otherUser ? { friend: firstUnreadConv.otherUser } : undefined,
      });
    } else {
      navigate('/friends');
    }
  };

  return (
    <nav
      className={`mobile-bottom-nav x-mobile-bottom-nav ${navHidden ? 'nav-scroll-hidden' : ''}`}
      aria-label="Mobile Navigation"
    >
      {/* 1. Home */}
      <button
        type="button"
        className={`mobile-nav-item ${isHomeActive ? 'active' : ''}`}
        onClick={() => navigate('/home')}
        aria-label="Home"
      >
        <div className="mobile-nav-icon-wrap">
          <i className="fa-solid fa-house" />
        </div>
        <span className="mobile-nav-label">Home</span>
      </button>

      {/* 2. Friends */}
      <button
        type="button"
        className={`mobile-nav-item ${isFriendsActive && !firstUnreadConv ? 'active' : ''}`}
        onClick={() => navigate('/friends')}
        aria-label={t('friends') || 'Friends'}
      >
        <div className="mobile-nav-icon-wrap">
          <i className="fa-regular fa-user" style={{ display: 'none' }} />
          <i className="fa-solid fa-user-group" />
          {hasPendingRequests && <span className="mobile-nav-reels-dot" />}
        </div>
        <span className="mobile-nav-label">Friends</span>
      </button>

      {/* 3. Center '+' Add Friend Birthday Button (GioStex Blue Accent) */}
      <button
        type="button"
        className="mobile-nav-plus-btn"
        onClick={handlePlusClick}
        aria-label="Add friend birthday"
        title="Add friend birthday manually"
      >
        <i className="fa-solid fa-plus" />
      </button>

      {/* 4. Messages */}
      <button
        type="button"
        className={`mobile-nav-item ${isChatOpen ? 'active' : ''}`}
        onClick={handleMessagesClick}
        aria-label={t('chats') || 'Messages'}
      >
        <div className="mobile-nav-icon-wrap">
          <i className="fa-regular fa-comment-dots" />
          {totalChatAlerts > 0 && (
            <span className="mobile-nav-badge is-alert-red">
              {totalChatAlerts > 99 ? '99+' : totalChatAlerts}
            </span>
          )}
        </div>
        <span className="mobile-nav-label">Messages</span>
      </button>

      {/* 5. Profile & Tools Menu */}
      <button
        type="button"
        className={`mobile-nav-item mobile-nav-menu ${menuOpen || isSettingsActive ? 'active' : ''}`}
        onClick={() => {
          window.dispatchEvent(new CustomEvent('open-mobile-menu'));
        }}
        aria-label="Profile"
        aria-expanded={menuOpen}
        title="Profile, Tools & Settings"
      >
        <div className="mobile-nav-icon-wrap">
          <i className="fa-regular fa-user" />
        </div>
        <span className="mobile-nav-label">Profile</span>
      </button>
    </nav>
  );
}
