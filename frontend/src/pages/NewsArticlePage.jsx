import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import HomeNewsFeed from '../components/HomeNewsFeed';
import { getNewsArticleBySlug } from '../api/newsApi';
import giostexLogo from '../assets/giostex-logo.jpeg';

/**
 * Dedicated Shareable News Route (/news and /news/:slug).
 * - Opens the shared article directly in the Tap-to-Read view while loading the full news grid behind it.
 * - Preserves a floating New-User Signup Popup above the feed for visitors who aren't signed in yet,
 *   automatically pausing/hiding it while a reader modal is actively covering the screen.
 */
export default function NewsArticlePage({ user }) {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [routeArticle, setRouteArticle] = useState(null);
  const [resolvingSlug, setResolvingSlug] = useState(Boolean(slug));
  const [isModalCovering, setIsModalCovering] = useState(Boolean(slug));
  const [signupDismissed, setSignupDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('gio_guest_signup_popup_dismissed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handleModalState = (e) => {
      setIsModalCovering(Boolean(e?.detail?.isOpen));
    };
    window.addEventListener('gio-news-modal-state', handleModalState);
    return () => window.removeEventListener('gio-news-modal-state', handleModalState);
  }, []);

  useEffect(() => {
    let active = true;
    if (!slug) {
      setRouteArticle(null);
      setResolvingSlug(false);
      return undefined;
    }
    setResolvingSlug(true);
    getNewsArticleBySlug(slug)
      .then((found) => {
        if (!active) return;
        setRouteArticle(found);
      })
      .finally(() => {
        if (active) setResolvingSlug(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const isGuest = !user;

  return (
    <div className="gio-standalone-news-page">
      <div className="gio-standalone-news-inner">
        {/* Back / Context Breadcrumb */}
        <div className="gio-standalone-news-breadcrumb">
          {user ? (
            <button
              type="button"
              className="gio-news-back-pill"
              onClick={() => navigate('/home')}
            >
              <i className="fa-solid fa-arrow-left" />
              <span>Back to Community Feed</span>
            </button>
          ) : (
            <div className="gio-guest-news-top-cta">
              <div className="gio-guest-brand-chip">
                <img src={giostexLogo} alt="GioStex" />
                <span>GioStex Global Newsroom</span>
              </div>
              <div className="gio-guest-auth-links">
                <Link to="/login" className="gio-guest-login-btn">Sign In</Link>
                <Link to="/register" className="gio-guest-signup-btn">Join Free</Link>
              </div>
            </div>
          )}
        </div>

        <HomeNewsFeed
          user={user}
          hasCommunityPosts={false}
          initialOpenArticle={routeArticle}
          resolvingInitialSlug={resolvingSlug}
          onReaderClosed={() => {
            if (slug) {
              navigate('/news', { replace: true });
            }
          }}
        />
      </div>

      {/* Floating New-User Signup Popup Layer above the feed (paused while reader modal covers screen) */}
      {isGuest && !signupDismissed && !isModalCovering && (
        <aside className="gio-new-user-signup-popup" role="region" aria-label="Join GioStex">
          <div className="gio-signup-popup-inner">
            <img src={giostexLogo} alt="GioStex" className="gio-signup-popup-logo" />
            <div className="gio-signup-popup-copy">
              <strong>New to GioStex? 👋</strong>
              <p>Translate chats &amp; global news automatically, and call family worldwide for free.</p>
            </div>
            <div className="gio-signup-popup-actions">
              <Link to="/register" className="gio-signup-popup-cta">
                Create Free Account
              </Link>
              <Link to="/login" className="gio-signup-popup-login">
                Log in
              </Link>
            </div>
            <button
              type="button"
              className="gio-signup-popup-close"
              aria-label="Dismiss signup popup"
              onClick={() => {
                setSignupDismissed(true);
                try {
                  sessionStorage.setItem('gio_guest_signup_popup_dismissed', '1');
                } catch {}
              }}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
