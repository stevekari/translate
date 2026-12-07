import { Link } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';

export default function Footer() {
  const year = new Date().getFullYear();
  const { t } = useLanguage();

  return (
    <footer className="app-footer">
      <div className="footer-top-border"></div>
      
      <div className="footer-content">
        <div className="footer-brand">
          <p className="footer-tagline">
            {t('connectTagline')} <br />{t('friendshipTagline')}
          </p>
        </div>

        <div className="footer-links">
          <div className="footer-col">
            <h4>{t('product')}</h4>
            <Link to="/friends">{t('friends')}</Link>
            <Link to="/settings">{t('settings')}</Link>
            <Link to="/about">{t('features')}</Link>
          </div>
          <div className="footer-col">
            <h4>{t('support')}</h4>
            <Link to="/legal">{t('helpCenter')}</Link>
            <Link to="/privacy">{t('privacy')}</Link>
            <Link to="/terms">{t('terms')}</Link>
          </div>
        </div>

        <div className="footer-social">
          <h4>{t('stayConnected')}</h4>
          <div className="social-icons">
            <a href="https://github.com/stevekari" aria-label="github"><i className="fa-brands fa-github"></i></a>
            <a href="https://www.linkedin.com/in/stephen-karikari/" aria-label="twitter"><i className="fa-brands fa-x-twitter"></i></a>
            <a href="#" aria-label="linkedin"><i className="fa-brands fa-linkedin"></i></a>
            <a href="#" aria-label="instagram"><i className="fa-brands fa-instagram"></i></a>
          </div>
        </div>
      </div>

      <div className="footer-bottom">
        <p className="footer-copyright">
          © {year} <span className="footer-brand-name">GioStex</span> • <Link to="/about">About</Link> • <Link to="/privacy">Privacy</Link> • <Link to="/terms">Terms</Link> • <Link to="/ad-choices">Ad Choices</Link> • <Link to="/cookies">Cookies</Link>
        </p>
        <p className="footer-made">{t('crafted')} <i className="fa-solid fa-heart"></i> by Steve</p>
      </div>
    </footer>
  );
}