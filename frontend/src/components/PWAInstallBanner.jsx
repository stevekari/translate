import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePWAInstall } from '../hooks/usePWAInstall';
import '../styles/pwa.css';

const COPY_BY_LANG = {
  en: {
    title: 'Install GioStex App',
    subtitle: 'One click to add to your Home Screen',
    button: 'Install',
    installing: 'Installing...',
    iosHint: 'Tap Share ↑ below, then "Add to Home Screen +"',
    barHint: 'Click the Install ⬇ icon in your browser bar above',
  },
  es: {
    title: 'Instalar GioStex',
    subtitle: 'Un clic para añadir a tu pantalla de inicio',
    button: 'Instalar',
    installing: 'Instalando...',
    iosHint: 'Toca Compartir ↑ y luego "Añadir a pantalla de inicio +"',
    barHint: 'Haz clic en el icono Instalar ⬇ en la barra superior',
  },
  fr: {
    title: 'Installer GioStex',
    subtitle: "Un clic pour ajouter à l'écran d'accueil",
    button: 'Installer',
    installing: 'Installation...',
    iosHint: 'Touchez Partager ↑ puis "Sur l’écran d’accueil +"',
    barHint: "Cliquez sur l'icône Installer ⬇ dans la barre d'adresse",
  },
  pt: {
    title: 'Instalar GioStex',
    subtitle: 'Um clique para adicionar à tela inicial',
    button: 'Instalar',
    installing: 'Instalando...',
    iosHint: 'Toque em Compartilhar ↑ e "Adicionar à Tela de Início +"',
    barHint: 'Clique no ícone Instalar ⬇ na barra de endereço',
  },
  de: {
    title: 'GioStex installieren',
    subtitle: 'Mit einem Klick zum Startbildschirm hinzufügen',
    button: 'Installieren',
    installing: 'Installiert...',
    iosHint: 'Tippe auf Teilen ↑ und "Zum Home-Bildschirm +"',
    barHint: 'Klicke oben in der Adressleiste auf Installieren ⬇',
  },
  tw: {
    title: 'Fa GioStex hyɛ wo fon so',
    subtitle: 'Mia prɛko pɛ na ɛbɛba wo Home Screen so',
    button: 'Install',
    installing: 'Ɛhyɛ so...',
    iosHint: 'Mia Share ↑ na paw "Add to Home Screen +"',
    barHint: 'Mia Install ⬇ agyiraehyɛdeɛ a ɛwɔ soro hɔ no',
  },
};

function resolveActiveLang() {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored =
      localStorage.getItem('gio_auth_lang') ||
      localStorage.getItem('preferredLanguage') ||
      navigator.language ||
      'en';
    const short = String(stored).toLowerCase().split('-')[0];
    return COPY_BY_LANG[short] ? short : 'en';
  } catch {
    return 'en';
  }
}

export default function PWAInstallBanner() {
  const location = useLocation();
  const {
    isInstalled,
    installing,
    quickTip,
    clearQuickTip,
    triggerInstall,
  } = usePWAInstall();

  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('gio_pwa_banner_hidden') === '1';
    } catch {
      return false;
    }
  });
  const [lang, setLang] = useState(resolveActiveLang);

  useEffect(() => {
    const syncLang = (e) => {
      const next = e?.detail?.language;
      if (next) {
        const short = String(next).toLowerCase().split('-')[0];
        setLang(COPY_BY_LANG[short] ? short : 'en');
      } else {
        setLang(resolveActiveLang());
      }
    };
    window.addEventListener('giochat-language-changed', syncLang);
    window.addEventListener('storage', syncLang);
    return () => {
      window.removeEventListener('giochat-language-changed', syncLang);
      window.removeEventListener('storage', syncLang);
    };
  }, []);

  useEffect(() => {
    if (!quickTip) return undefined;
    const timer = setTimeout(() => clearQuickTip(), 6500);
    return () => clearTimeout(timer);
  }, [quickTip, clearQuickTip]);

  // Allow any button in the app to re-open the banner or show quickTip
  useEffect(() => {
    const onShowBanner = () => {
      try {
        sessionStorage.removeItem('gio_pwa_banner_hidden');
      } catch (_) {}
      setDismissed(false);
    };
    window.addEventListener('gio-pwa-open-banner', onShowBanner);
    return () => window.removeEventListener('gio-pwa-open-banner', onShowBanner);
  }, []);

  const isChatScreen = location.pathname.startsWith('/chat/');
  if (isInstalled || dismissed || isChatScreen) {
    return null;
  }

  const copy = COPY_BY_LANG[lang] || COPY_BY_LANG.en;
  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';

  const handleDismiss = () => {
    setDismissed(true);
    clearQuickTip();
    try {
      sessionStorage.setItem('gio_pwa_banner_hidden', '1');
    } catch (_) {}
  };

  return (
    <div
      className={`gio-pwa-bar ${isAuthPage ? 'is-auth-page' : ''}`}
      role="region"
      aria-label={copy.title}
    >
      <div className="gio-pwa-bar-inner">
        <img
          src="/icons/icon-192x192.png"
          alt="GioStex"
          className="gio-pwa-icon"
        />

        <div className="gio-pwa-copy">
          <div className="gio-pwa-title">{copy.title}</div>
          <div className="gio-pwa-sub">
            {quickTip === 'ios'
              ? copy.iosHint
              : quickTip === 'addressbar'
              ? copy.barHint
              : copy.subtitle}
          </div>
        </div>

        <button
          type="button"
          className="gio-pwa-install-btn"
          onClick={triggerInstall}
          disabled={installing}
        >
          <i className={`fa-solid ${installing ? 'fa-spinner fa-spin' : 'fa-download'}`} />
          <span>{installing ? copy.installing : copy.button}</span>
        </button>

        <button
          type="button"
          className="gio-pwa-close-btn"
          onClick={handleDismiss}
          aria-label="Hide install bar"
          title="Hide"
        >
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
    </div>
  );
}
