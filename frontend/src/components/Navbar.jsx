import { useMemo, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import chatImg from '../assets/giostex-logo.jpeg';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { resolveAvatarUrl } from '../utils/avatarUrl';

export default function Navbar({ user, onLogout, isChatOpen }) {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { language, t } = useLanguage();

  const conversations = useSelector((state) => state.chat?.conversations || {});

  const pendingRequestsCount = useMemo(() => {
    const myId = user?.userId || user?.id;
    return Object.values(conversations).filter(
      (c) => c.status === 'PENDING' && c.initiatorId != null && String(c.initiatorId) !== String(myId)
    ).length;
  }, [conversations, user]);

  const isHome = location.pathname === '/home' || location.pathname === '/feed';
  const isFriends = location.pathname === '/friends';
  const isCalls = location.pathname === '/calls';

  const avatarSrc = resolveAvatarUrl(user?.avatarUrl, user?.displayName || user?.username);

  const handleLogout = () => {
    onLogout();
    navigate('/login');
  };

  return (
    <nav className="navbar fb-navbar">
      {/* Left: Logo */}
      <div className="fb-nav-left">
        <Link to="/home" className="fb-brand" title="GioStex Home">
          <img className="fb-logo" src={chatImg} alt="GioStex" />
        </Link>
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
            title={t('friends') || 'Friends'}
            aria-label="Friends"
          >
            <i className="fa-solid fa-user-group" />
            {pendingRequestsCount > 0 && (
              <span className="fb-tab-badge">{pendingRequestsCount > 99 ? '99+' : pendingRequestsCount}</span>
            )}
          </Link>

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

      {/* Right: Profile + Logout */}
      {user && (
        <div className="fb-nav-right">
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
                />
                <span className="fb-status-badge online" />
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
                  onClick={() => {
                    setProfileMenuOpen(false);
                    handleLogout();
                  }}
                >
                  <span className="fb-profile-menu-icon"><i className="fa-solid fa-arrow-right-from-bracket" /></span>
                  <span>{t('logout') || 'Log out'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
