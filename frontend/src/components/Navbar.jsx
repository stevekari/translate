import { useEffect, useMemo, useState, lazy, Suspense } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import chatImg from '../assets/giostex-logo.jpeg';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useWeather } from '../contexts/WeatherContext';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { setMyStatus } from '../store/slices/presenceSlice';
import MobileMenuModal from './MobileMenuModal';
import GlobalSearchBar from './GlobalSearchBar';

const GlobalCommunityModal = lazy(() => import('./GlobalCommunityModal'));
const LiveScoresModal = lazy(() => import('./LiveScoresModal'));
const AiAssistantModal = lazy(() => import('./AiAssistantModal'));
const VoiceTranslateModal = lazy(() => import('./VoiceTranslateModal'));
const QRRoomModal = lazy(() => import('./QRRoomModal'));

export default function Navbar({ user, onLogout, isChatOpen }) {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [communityModalOpen, setCommunityModalOpen] = useState(false);
  const [liveScoresOpen, setLiveScoresOpen] = useState(false);
  const [gioAiOpen, setGioAiOpen] = useState(false);
  const [voiceTranslateOpen, setVoiceTranslateOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { theme, toggleTheme } = useTheme();
  const { language, t } = useLanguage();
  const weatherCtx = useWeather();
  const { isInstalled, installing, triggerInstall } = usePWAInstall();

  const conversations = useSelector((state) => state.chat?.conversations || {});
  const myStatus = useSelector((state) => state.presence?.myStatus || 'online');

  // Listen for MobileBottomNav 'open-mobile-menu' and 'open-gioai-assistant' events across all pages
  useEffect(() => {
    const handleOpenMenu = () => setMobileMenuOpen((prev) => !prev);
    const handleCloseMenu = () => setMobileMenuOpen(false);
    const handleOpenGioAi = () => setGioAiOpen(true);

    window.addEventListener('open-mobile-menu', handleOpenMenu);
    window.addEventListener('close-mobile-menu', handleCloseMenu);
    window.addEventListener('open-gioai-assistant', handleOpenGioAi);
    return () => {
      window.removeEventListener('open-mobile-menu', handleOpenMenu);
      window.removeEventListener('close-mobile-menu', handleCloseMenu);
      window.removeEventListener('open-gioai-assistant', handleOpenGioAi);
    };
  }, []);

  // Broadcast menu open state so MobileBottomNav highlights Menu when open
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('mobile-menu-state-changed', { detail: { isOpen: mobileMenuOpen } })
    );
  }, [mobileMenuOpen]);

  // Close mobile menu automatically on route navigation
  useEffect(() => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  const pendingRequestsCount = useMemo(() => {
    const myId = user?.userId || user?.id;
    return Object.values(conversations).filter(
      (c) => c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) !== String(myId)
    ).length;
  }, [conversations, user]);

  const { unreadMessagesCount, firstUnreadConversation } = useMemo(() => {
    const unreadList = Object.values(conversations).filter(
      (c) => c.status !== 'PENDING' && Number(c.unread || 0) > 0
    );
    const total = unreadList.reduce((sum, c) => sum + Number(c.unread || 0), 0);
    return {
      unreadMessagesCount: total,
      firstUnreadConversation: unreadList[0] || null,
    };
  }, [conversations]);

  const isHome = location.pathname === '/home' || location.pathname === '/feed';
  const isFriends = location.pathname === '/friends';
  const isChat = location.pathname.startsWith('/chat/');
  const isCalls = location.pathname === '/calls';

  const avatarSrc = resolveAvatarUrl(
    user?.avatarUrl || user?.avatar,
    user?.displayName || user?.username
  );

  const handleLogout = () => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
    onLogout();
    navigate('/login');
  };

  const handleStatusChange = (nextStatus) => {
    dispatch(setMyStatus(nextStatus));
  };

  return (
    <>
      <nav className="navbar fb-navbar">
        {/* Left: Mobile Profile Trigger + Logo */}
        <div className="fb-nav-left">
          {user && (
            <button
              type="button"
              className="fb-mobile-avatar-trigger"
              onClick={() => setMobileMenuOpen(true)}
              title="Open Menu"
              aria-label="Open Menu"
            >
              <img
                src={avatarSrc}
                alt={user.displayName || user.username}
                className="fb-mobile-top-avatar"
                onError={(e) => handleAvatarError(e, user.displayName || user.username)}
              />
              <span className={`fb-mobile-top-dot ${myStatus || 'online'}`} />
            </button>
          )}
          <Link to="/home" className="fb-brand" title="GioStex Home">
            <img className="fb-logo" src={chatImg} alt="GioStex" />
          </Link>
          {user && (
            <GlobalSearchBar
              user={user}
              weather={weatherCtx?.weather}
              formatTemp={weatherCtx?.formatTemp}
              mobileOpen={mobileSearchOpen}
              onCloseMobile={() => setMobileSearchOpen(false)}
              onOpenWeather={() => weatherCtx?.openWeatherModal?.()}
              onOpenLiveScores={(query) => {
                setLiveScoresOpen(true);
              }}
              onOpenGioAi={(query) => setGioAiOpen(true)}
              onOpenGlobalCommunity={() => setCommunityModalOpen(true)}
              onOpenVoiceTranslate={() => setVoiceTranslateOpen(true)}
              onOpenQR={() => setQrModalOpen(true)}
              onSelectUserProfile={(person) => {
                window.dispatchEvent(
                  new CustomEvent('giochat-open-user-profile', {
                    detail: { user: person },
                  })
                );
              }}
            />
          )}
        </div>

        {/* Center: Simple Navigation Tabs */}
        {user && (
          <div className="fb-nav-center">
            <Link
              to="/home"
              className={`fb-tab ${isHome ? 'active' : ''}`}
              title="Home"
              aria-label="Home"
            >
              <i className="fa-solid fa-house" />
            </Link>

            <Link
              to="/friends"
              className={`fb-tab ${isFriends ? 'active' : ''}`}
              title={t('friends') || 'Friend Requests & Friends'}
              aria-label="Friends"
            >
              <i className="fa-solid fa-user-group" />
              {pendingRequestsCount > 0 && (
                <span className="fb-tab-badge">{pendingRequestsCount > 99 ? '99+' : pendingRequestsCount}</span>
              )}
            </Link>

            <button
              type="button"
              className={`fb-tab ${isChat ? 'active' : ''}`}
              title={unreadMessagesCount > 0 ? `${unreadMessagesCount} unread messages` : (t('chats') || 'Messages')}
              aria-label="Messages"
              onClick={() => {
                if (firstUnreadConversation?.conversationId) {
                  navigate(`/chat/${firstUnreadConversation.conversationId}`, {
                    state: firstUnreadConversation.otherUser
                      ? { friend: firstUnreadConversation.otherUser }
                      : undefined,
                  });
                } else {
                  navigate('/friends');
                }
              }}
            >
              <i className="fa-solid fa-comment-dots" />
              {unreadMessagesCount > 0 && (
                <span className="fb-tab-badge is-message-badge">
                  {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                </span>
              )}
            </button>

            <Link
              to="/calls"
              className={`fb-tab ${isCalls ? 'active' : ''}`}
              title="Calls"
              aria-label="Calls"
            >
              <i className="fa-solid fa-phone" />
            </Link>
          </div>
        )}

        {/* Right: 1-Click Install + Profile + Logout */}
        <div className="fb-nav-right">
          {user && (
            <button
              type="button"
              className="fb-circle-btn fb-mobile-search-btn"
              onClick={() => setMobileSearchOpen((open) => !open)}
              title="Search friends and news"
              aria-label="Search friends and news"
              aria-expanded={mobileSearchOpen}
            >
              <i className="fa-solid fa-magnifying-glass" />
            </button>
          )}
          {!isInstalled && (
            <button
              type="button"
              className="fb-nav-install-pill"
              onClick={triggerInstall}
              disabled={installing}
              title="Install GioStex on Home Screen"
              aria-label="Install GioStex on Home Screen"
            >
              <i className={`fa-solid ${installing ? 'fa-spinner fa-spin' : 'fa-download'}`} />
              <span>{installing ? 'Installing...' : 'Install App'}</span>
            </button>
          )}
          {user && (
            <>
              <button
                type="button"
                className="fb-circle-btn fb-nav-theme-btn"
                onClick={toggleTheme}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              >
                <i className={`fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`} />
              </button>
              <div className="fb-profile-menu-wrap">
                <button
                  type="button"
                  className="fb-profile-wrap fb-profile-trigger"
                  title={`${user.displayName || user.username} — Profile menu`}
                  aria-label="Open profile menu"
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                >
                  <div className="fb-avatar-container">
                    <img
                      src={avatarSrc}
                      alt={user.username}
                      className="fb-profile-avatar"
                      onError={(e) => handleAvatarError(e, user.displayName || user.username)}
                    />
                    <span className={`fb-status-badge ${myStatus || 'online'}`} />
                  </div>
                  <span className="fb-profile-name">{user.displayName || user.username}</span>
                  <i className="fa-solid fa-caret-down fb-profile-caret" aria-hidden="true" />
                </button>
                {profileMenuOpen && (
                  <div className="fb-profile-menu" role="menu" aria-label="Profile options">
                    <div className="fb-profile-menu-heading">
                      <strong>{user.displayName || user.username}</strong>
                      <span>@{user.username}</span>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="fb-profile-menu-item"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigate('/settings');
                      }}
                    >
                      <span className="fb-profile-menu-icon"><i className="fa-solid fa-gear" /></span>
                      <span>{t('settings') || 'Settings'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="fb-profile-menu-item"
                      onClick={handleLogout}
                    >
                      <span className="fb-profile-menu-icon"><i className="fa-solid fa-arrow-right-from-bracket" /></span>
                      <span>{t('logout') || 'Log out'}</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </nav>

      {/* Mobile Navigation Drawer & Quick Tools */}
      {user && (
        <MobileMenuModal
          isOpen={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
          user={user}
          onLogout={handleLogout}
          onOpenGlobalCommunity={() => setCommunityModalOpen(true)}
          onOpenLiveScores={() => setLiveScoresOpen(true)}
          onOpenWeather={() => weatherCtx?.openWeatherModal?.()}
          onOpenGioAi={() => setGioAiOpen(true)}
          onOpenVoiceTranslate={() => setVoiceTranslateOpen(true)}
          onOpenQR={() => setQrModalOpen(true)}
          theme={theme}
          toggleTheme={toggleTheme}
          myStatus={myStatus}
          onStatusChange={handleStatusChange}
          weather={weatherCtx?.weather}
          formatTemp={weatherCtx?.formatTemp}
        />
      )}

      {/* Lazy-Loaded Tool Modals Opened From Mobile Menu / Bottom Nav */}
      <Suspense fallback={null}>
        {communityModalOpen && (
          <GlobalCommunityModal
            isOpen={communityModalOpen}
            onClose={() => setCommunityModalOpen(false)}
            user={user}
          />
        )}
        {liveScoresOpen && (
          <LiveScoresModal
            isOpen={liveScoresOpen}
            onClose={() => setLiveScoresOpen(false)}
          />
        )}
        {gioAiOpen && (
          <AiAssistantModal
            isOpen={gioAiOpen}
            onClose={() => setGioAiOpen(false)}
            preferredLanguage={language || 'en'}
          />
        )}
        {voiceTranslateOpen && (
          <VoiceTranslateModal
            isOpen={voiceTranslateOpen}
            onClose={() => setVoiceTranslateOpen(false)}
            initialSourceLang={language || 'en'}
          />
        )}
        {qrModalOpen && (
          <QRRoomModal
            user={user}
            onClose={() => setQrModalOpen(false)}
          />
        )}
      </Suspense>
    </>
  );
}
