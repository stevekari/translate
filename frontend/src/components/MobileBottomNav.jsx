import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../hooks/useAuth';

export default function MobileBottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { t } = useLanguage();
  const { user } = useAuth();
  const conversations = useSelector((state) => state.chat?.conversations || {});
  const [navHidden, setNavHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const handleMenuState = (e) => {
      setMenuOpen(Boolean(e?.detail?.isOpen));
    };
    window.addEventListener('mobile-menu-state-changed', handleMenuState);
    return () => window.removeEventListener('mobile-menu-state-changed', handleMenuState);
  }, []);

  const totalChatAlerts = useMemo(() => {
    const myId = user?.userId || user?.id;
    let count = 0;
    Object.values(conversations).forEach((c) => {
      if (c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) !== String(myId)) {
        count += 1;
      } else if (c.status !== 'PENDING') {
        count += Number(c.unread || 0);
      }
    });
    return count;
  }, [conversations, user]);

  const isHomeActive = location.pathname === '/home' || location.pathname === '/feed';
  const isFriendsActive = location.pathname === '/friends';
  const isSettingsActive = location.pathname === '/settings';
  const isChatOpen = location.pathname.startsWith('/chat/');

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

  // If in an active chat screen on mobile, hide bottom menu so chat input gets full space
  if (isChatOpen) {
    return null;
  }

  return (
    <nav
      className={`mobile-bottom-nav x-mobile-bottom-nav ${navHidden ? 'nav-scroll-hidden' : ''}`}
      aria-label="Mobile Navigation"
    >
      {/* 1. Home Timeline (X Home) */}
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

      {/* 2. Reels / 5h Statuses */}
      <button
        type="button"
        className="mobile-nav-item"
        onClick={() => {
          if (location.pathname !== '/home') {
            navigate('/home');
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('open-reels-viewer', { detail: { index: 0 } }));
            }, 350);
          } else {
            window.dispatchEvent(new CustomEvent('open-reels-viewer', { detail: { index: 0 } }));
          }
        }}
        aria-label="Reels"
        title="Watch 5-hour reels & statuses"
      >
        <div className="mobile-nav-icon-wrap reels-nav-icon">
          <i className="fa-solid fa-clapperboard" />
          <span className="mobile-nav-reels-dot" />
        </div>
        <span className="mobile-nav-label">Reels</span>
      </button>

      {/* 3. Direct Messages / Chats (Distinct Chat Bubble Icon) */}
      <button
        type="button"
        className={`mobile-nav-item ${isFriendsActive ? 'active' : ''}`}
        onClick={() => navigate('/friends')}
        aria-label={t('chats')}
      >
        <div className="mobile-nav-icon-wrap">
          <i className={`fa-${isFriendsActive ? 'solid' : 'regular'} fa-comment-dots`} />
          {totalChatAlerts > 0 && (
            <span className="mobile-nav-badge">
              {totalChatAlerts > 99 ? '99+' : totalChatAlerts}
            </span>
          )}
        </div>
        <span className="mobile-nav-label">{t('chats')}</span>
      </button>

      {/* 4. GioAI Assistant (X Grok-style center-right sparkle) */}
      <button
        type="button"
        className="mobile-nav-item mobile-nav-gioai"
        onClick={() => {
          window.dispatchEvent(new CustomEvent('open-gioai-assistant'));
        }}
        aria-label="GioAI Assistant"
        title="✨ GioAI Assistant"
      >
        <div className="mobile-nav-icon-wrap gioai-mobile-icon-wrap">
          <i className="fa-solid fa-wand-magic-sparkles" />
        </div>
        <span className="mobile-nav-label">GioAI</span>
      </button>

      {/* 5. Menu / Account */}
      <button
        type="button"
        className={`mobile-nav-item mobile-nav-menu ${menuOpen || isSettingsActive ? 'active' : ''}`}
        onClick={() => {
          window.dispatchEvent(new CustomEvent('open-mobile-menu'));
        }}
        aria-label="Menu"
        aria-expanded={menuOpen}
        title="More Menu - Profile, Live Scores, Weather, Settings"
      >
        <div className="mobile-nav-icon-wrap">
          <i className="fa-solid fa-bars" />
        </div>
        <span className="mobile-nav-label">Menu</span>
      </button>
    </nav>
  );
}
