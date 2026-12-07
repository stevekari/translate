import { useState, useMemo, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import chatImg from '../assets/giostex-logo.jpeg';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { setMyStatus } from '../store/slices/presenceSlice';
import { resolveAvatarUrl, handleAvatarError } from '../utils/avatarUrl';
import QRRoomModal from './QRRoomModal';
import VoiceTranslateModal from './VoiceTranslateModal';
import AiAssistantModal from './AiAssistantModal';
import LiveScoresModal from './LiveScoresModal';
import MobileMenuModal from './MobileMenuModal';
import GlobalCommunityModal from './GlobalCommunityModal';
import LanguagePickerModal from './LanguagePickerModal';
import { getLanguageInfo } from '../utils/languages';
import { getRealFootballScores } from '../api/footballApi';
import { useWeather } from '../contexts/WeatherContext';
import GlobalSearchBar from './GlobalSearchBar';
import UserProfileModal from './UserProfileModal';
import { startConversation } from '../api/conversationApi';

export default function Navbar({ user, onLogout, isChatOpen }) {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, languageOptions, t } = useLanguage();
  const { isStandalone, installApp } = usePWAInstall();
  const myStatus = useSelector((state) => state.presence?.myStatus || 'online');
  const conversations = useSelector((state) => state.chat?.conversations || {});

  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchProfileUser, setSearchProfileUser] = useState(null);
  const [scoreSearchInitial, setScoreSearchInitial] = useState({ query: '', match: null });
  const [aiInitialQuestion, setAiInitialQuestion] = useState('');
  const [showQRModal, setShowQRModal] = useState(false);
  const [showVoiceTranslateModal, setShowVoiceTranslateModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showLiveScoresModal, setShowLiveScoresModal] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showGlobalCommunityModal, setShowGlobalCommunityModal] = useState(false);
  const [showQuickLangModal, setShowQuickLangModal] = useState(false);
  const [liveMatchesCount, setLiveMatchesCount] = useState(0);
  const activeLangCode = user?.preferredLanguage || language || 'en';
  const activeLangInfo = getLanguageInfo(activeLangCode);

  useEffect(() => {
    let isMounted = true;
    getRealFootballScores('today', false)
      .then((data) => {
        if (isMounted && Array.isArray(data)) {
          const count = data.filter((m) => m.isLive).length;
          setLiveMatchesCount(count);
        }
      })
      .catch(() => {});

    // Listen to custom global events to trigger modals from anywhere
    const handleOpenAi = () => setShowAiModal(true);
    const handleOpenLivescore = () => setShowLiveScoresModal(true);
    const handleOpenMobileMenu = () => setShowMobileMenu(true);
    const handleOpenCommunity = () => setShowGlobalCommunityModal(true);

    window.addEventListener('open-gioai-assistant', handleOpenAi);
    window.addEventListener('open-livescores-modal', handleOpenLivescore);
    window.addEventListener('open-mobile-menu', handleOpenMobileMenu);
    window.addEventListener('open-global-community-modal', handleOpenCommunity);

    return () => {
      isMounted = false;
      window.removeEventListener('open-gioai-assistant', handleOpenAi);
      window.removeEventListener('open-livescores-modal', handleOpenLivescore);
      window.removeEventListener('open-mobile-menu', handleOpenMobileMenu);
      window.removeEventListener('open-global-community-modal', handleOpenCommunity);
    };
  }, []);
  const { weather, formatTemp, showWeatherModal, openWeatherModal, tWeather } = useWeather();

  const pendingRequestsCount = useMemo(() => {
    const myId = user?.userId || user?.id;
    return Object.values(conversations).filter(
      (c) => c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) !== String(myId)
    ).length;
  }, [conversations, user]);

  const isHome = location.pathname === '/home' || location.pathname === '/feed';
  const isFriends = location.pathname === '/friends';
  const isCalls = location.pathname === '/calls';
  const isSettings = location.pathname === '/settings';

  const avatarSrc = resolveAvatarUrl(user?.avatarUrl, user?.displayName || user?.username);

  const handleLogout = () => {
    onLogout();
    navigate('/login');
  };

  const handleStatusChange = (e) => {
    dispatch(setMyStatus(e.target.value));
  };

  return (
    <nav className="navbar fb-navbar">
      {/* 1. Left: Mobile User Avatar (X Style) + Logo + Universal Global Search */}
      <div className="fb-nav-left">
        {user && (
          <button
            type="button"
            className="fb-mobile-avatar-trigger"
            onClick={() => setShowMobileMenu(true)}
            title="Account, Status, Theme & Menu"
            aria-label="Open account menu"
          >
            <img
              src={avatarSrc}
              alt={user.username}
              className="fb-mobile-top-avatar"
              onError={(e) => handleAvatarError(e, user?.displayName || user?.username)}
            />
            <span className={`fb-mobile-top-dot ${myStatus}`} />
          </button>
        )}

        <Link to="/home" className="fb-brand" title="GioStex Home">
          <img className="fb-logo" src={chatImg} alt="GioStex" />
        </Link>

        {user && (
          <GlobalSearchBar
            user={user}
            weather={weather}
            formatTemp={formatTemp}
            mobileOpen={mobileSearchOpen}
            onCloseMobile={() => setMobileSearchOpen(false)}
            onOpenWeather={openWeatherModal}
            onOpenLiveScores={(q, match) => {
              setScoreSearchInitial({ query: q || '', match: match || null });
              setShowLiveScoresModal(true);
            }}
            onOpenGioAi={(q) => {
              setAiInitialQuestion(q || '');
              setShowAiModal(true);
            }}
            onOpenGlobalCommunity={() => setShowGlobalCommunityModal(true)}
            onOpenVoiceTranslate={() => setShowVoiceTranslateModal(true)}
            onOpenQR={() => setShowQRModal(true)}
            onSelectUserProfile={(person) => setSearchProfileUser(person)}
          />
        )}
      </div>

      {/* 2. Facebook Center: Iconic Centered Navigation Tabs */}
      {user && (
        <div className="fb-nav-center nav-desktop-only">
          <Link
            to="/home"
            className={`fb-tab ${isHome ? 'active' : ''}`}
            title="Home"
            aria-label="Home"
          >
            <div className="fb-tab-icon-wrap">
              <i className="fa-solid fa-house" />
            </div>
          </Link>

          <Link
            to="/friends"
            className={`fb-tab ${isFriends ? 'active' : ''}`}
            title={t('friends') || 'Friends & Messages'}
            aria-label={t('friends')}
          >
            <div className="fb-tab-icon-wrap">
              <i className="fa-solid fa-user-group" />
              {pendingRequestsCount > 0 && (
                <span className="fb-tab-badge">{pendingRequestsCount > 99 ? '99+' : pendingRequestsCount}</span>
              )}
            </div>
          </Link>

          <Link
            to="/calls"
            className={`fb-tab ${isCalls ? 'active' : ''}`}
            title={t('calls') || 'Calls & Video'}
            aria-label={t('calls')}
          >
            <div className="fb-tab-icon-wrap">
              <i className="fa-solid fa-video" />
            </div>
          </Link>

          {/* Facebook Center Tab: Community & Friends */}
          <button
            type="button"
            className={`fb-tab ${showGlobalCommunityModal ? 'active' : ''}`}
            onClick={() => setShowGlobalCommunityModal((prev) => !prev)}
            title="Global Community & Friends - Select & Share"
            aria-label="Global Community & Friends"
          >
            <div className="fb-tab-icon-wrap">
              <i className="fa-solid fa-users" />
            </div>
          </button>

          {/* Weather Tab - positioned at the top right after video call */}
          <button
            type="button"
            className={`fb-tab weather-nav-tab ${showWeatherModal ? 'active' : ''}`}
            onClick={openWeatherModal}
            title={weather ? `${tWeather ? tWeather('weather') : 'Weather'}: ${weather.cityName} (${formatTemp(weather.temperature)})` : (tWeather ? tWeather('weatherAndForecast') : 'Weather & Forecast')}
            aria-label={tWeather ? tWeather('weatherAndForecast') : 'Weather & Forecast'}
          >
            <div className="fb-tab-icon-wrap weather-tab-icon-wrap">
              <i className={weather?.conditionIcon || 'fa-solid fa-cloud-sun'} style={{ color: weather?.conditionColor || '#f59e0b' }} />
              {weather?.cityName && (
                <span className="weather-mini-city">{weather.cityName}</span>
              )}
              {weather?.temperature != null && (
                <span className="weather-mini-temp">{formatTemp(weather.temperature)}</span>
              )}
            </div>
          </button>
        </div>
      )}

      {/* 3. Facebook Right: Clean circular actions, Messenger, GioAI, Profile with Online status badge, Logout */}
      {user && (
        <div className="fb-nav-right">
          <button
            type="button"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            className={`fb-circle-btn fb-mobile-search-btn ${mobileSearchOpen ? 'active' : ''}`}
            title="Search friends, news, scores & app"
            aria-label="Open global search"
          >
            <i className="fa-solid fa-magnifying-glass" />
          </button>

          {/* ⚽ Top Navbar Live Football Scores - reduced height, always visible */}
          <button
            type="button"
            onClick={() => {
              setScoreSearchInitial({ query: '', match: null });
              setShowLiveScoresModal(true);
            }}
            className={`top-navbar-livescore-btn ${showLiveScoresModal ? 'active' : ''}`}
            title={liveMatchesCount > 0 ? `⚽ ${liveMatchesCount} Matches Live - Click for Match Center` : '⚽ Live Football Scores - Click for Match Center'}
            aria-label="Live Football Scores"
          >
            <i className="fa-solid fa-futbol" />
            <span className="top-livescore-text">
              {liveMatchesCount > 0 ? `${liveMatchesCount} LIVE` : 'Scores'}
            </span>
            <span className="status-live-dot" />
          </button>

          {/* Facebook Messenger Action Button */}
          <Link
            to="/friends"
            className={`fb-circle-btn fb-messenger-nav-btn ${isFriends ? 'active' : ''}`}
            title="Messenger - Chats & Messages"
            aria-label="Messenger"
          >
            <i className="fa-brands fa-facebook-messenger" />
          </Link>

          {/* GioAI Quick Button */}
          <button
            type="button"
            onClick={() => setShowAiModal(true)}
            className={`fb-circle-btn gioai-circle-btn ${showAiModal ? 'active' : ''}`}
            title="✨ GioAI Assistant - Answers, Explanations & Translations"
            aria-label="GioAI Assistant"
          >
            <i className="fa-solid fa-wand-magic-sparkles" />
          </button>

          {/* Quick Global Language Switcher Pill */}
          <button
            type="button"
            onClick={() => setShowQuickLangModal(true)}
            className="fb-lang-pill-btn"
            title={`Language: ${activeLangInfo.name} — Click to switch anytime`}
            aria-label="Change translation and app language"
          >
            <span>{activeLangInfo.flag}</span>
            <span>{activeLangInfo.code.toUpperCase()}</span>
            <i className="fa-solid fa-chevron-down" />
          </button>

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="fb-circle-btn theme-toggle"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme"
          >
            <i className={`fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`} />
          </button>

          {/* User Profile Avatar with Facebook-style live online status indicator */}
          <div className="fb-profile-wrap">
            <Link
              to="/settings"
              className={`fb-profile-btn ${isSettings ? 'active' : ''}`}
              title={`${user.displayName || user.username} (${myStatus})`}
            >
              <div className="fb-avatar-container">
                <img
                  src={avatarSrc}
                  alt={user.username}
                  className="fb-profile-avatar"
                  onError={(e) => handleAvatarError(e, user?.displayName || user?.username)}
                />
                <span className={`fb-status-badge ${myStatus}`} />
                <select
                  className="fb-status-badge-select"
                  value={myStatus}
                  onChange={handleStatusChange}
                  onClick={(e) => e.stopPropagation()}
                  title={`Your status: ${myStatus}. Click to change.`}
                  aria-label="Change online status"
                >
                  <option value="online">🟢 Online</option>
                  <option value="busy">🟡 Busy</option>
                  <option value="offline">⚪ Offline</option>
                </select>
              </div>
              <span className="fb-profile-name nav-desktop-only">
                {user.displayName || user.username}
              </span>
            </Link>
          </div>

          {/* Mobile Menu Hamburger Button */}
          <button
            type="button"
            onClick={() => setShowMobileMenu(true)}
            className="fb-circle-btn fb-mobile-menu-btn"
            title="Menu - Live Scores, Weather, Settings & Tools"
            aria-label="Open mobile menu"
          >
            <i className="fa-solid fa-bars" />
          </button>

          {/* Logout Button */}
          <button
            onClick={handleLogout}
            className="fb-circle-btn fb-logout-btn"
            title={t('logout')}
            aria-label={t('logout')}
          >
            <i className="fa-solid fa-arrow-right-from-bracket" />
          </button>
        </div>
      )}
      {showQRModal && (
        <QRRoomModal user={user} onClose={() => setShowQRModal(false)} />
      )}
      {showVoiceTranslateModal && (
        <VoiceTranslateModal
          isOpen={showVoiceTranslateModal}
          onClose={() => setShowVoiceTranslateModal(false)}
          initialSourceLang={user?.preferredLanguage || language || 'en'}
          initialTargetLang={user?.preferredLanguage || language || 'en'}
        />
      )}
      {showAiModal && (
        <AiAssistantModal
          isOpen={showAiModal}
          onClose={() => {
            setShowAiModal(false);
            setAiInitialQuestion('');
          }}
          initialQuestion={aiInitialQuestion}
          chatPartnerName={user?.displayName || 'GioStex'}
          preferredLanguage={user?.preferredLanguage || language || 'en'}
        />
      )}
      {showLiveScoresModal && (
        <LiveScoresModal
          isOpen={showLiveScoresModal}
          onClose={() => {
            setShowLiveScoresModal(false);
            setScoreSearchInitial({ query: '', match: null });
          }}
          initialFilter={liveMatchesCount > 0 ? 'live' : 'all'}
          initialSearch={scoreSearchInitial.query}
          initialMatch={scoreSearchInitial.match}
        />
      )}
      {searchProfileUser && (
        <UserProfileModal
          user={searchProfileUser}
          userId={searchProfileUser.id || searchProfileUser.userId}
          onClose={() => setSearchProfileUser(null)}
          onStartCall={async (friend, type) => {
            setSearchProfileUser(null);
            try {
              const res = await startConversation(friend.id || friend.userId);
              if (res?.conversationId) {
                navigate(`/chat/${res.conversationId}`, {
                  state: { friend, startCallOnMount: type },
                });
              }
            } catch {}
          }}
        />
      )}
      {showMobileMenu && (
        <MobileMenuModal
          isOpen={showMobileMenu}
          onClose={() => setShowMobileMenu(false)}
          user={user}
          onLogout={handleLogout}
          onOpenGlobalCommunity={() => setShowGlobalCommunityModal(true)}
          onOpenLiveScores={() => setShowLiveScoresModal(true)}
          onOpenWeather={openWeatherModal}
          onOpenGioAi={() => setShowAiModal(true)}
          onOpenVoiceTranslate={() => setShowVoiceTranslateModal(true)}
          onOpenQR={() => setShowQRModal(true)}
          theme={theme}
          toggleTheme={toggleTheme}
          myStatus={myStatus}
          onStatusChange={handleStatusChange}
          liveMatchesCount={liveMatchesCount}
          weather={weather}
          formatTemp={formatTemp}
        />
      )}
      {showGlobalCommunityModal && (
        <GlobalCommunityModal
          isOpen={showGlobalCommunityModal}
          onClose={() => setShowGlobalCommunityModal(false)}
          user={user}
        />
      )}
      <LanguagePickerModal
        isOpen={showQuickLangModal}
        onClose={() => setShowQuickLangModal(false)}
        currentLanguage={activeLangCode}
        onSelectLanguage={(code) => setLanguage(code)}
        title="App & Translation Language"
        subtitle="Switch immediately — posts, chats, and news update right away"
      />
    </nav>
  );
}
