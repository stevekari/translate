import React from 'react';

const FRIENDLY_COPY = {
  en: {
    title: 'Quick refresh needed',
    subtitle: 'Your chats and account are safe. Tap below to go right back to GioStex.',
    backBtn: 'Back to App',
  },
  es: {
    title: 'Un momento',
    subtitle: 'Tus chats y tu cuenta están seguros. Toca abajo para volver a GioStex.',
    backBtn: 'Volver a la App',
  },
  fr: {
    title: 'Un petit instant',
    subtitle: 'Vos messages et votre compte sont en sécurité. Appuyez ci-dessous pour revenir à GioStex.',
    backBtn: "Retour à l'application",
  },
  pt: {
    title: 'Só um instante',
    subtitle: 'Suas conversas e sua conta estão seguras. Toque abaixo para voltar ao GioStex.',
    backBtn: 'Voltar ao App',
  },
  de: {
    title: 'Kurze Aktualisierung',
    subtitle: 'Deine Chats und dein Konto sind sicher. Tippe unten, um zu GioStex zurückzukehren.',
    backBtn: 'Zurück zur App',
  },
  tw: {
    title: 'Twɛn kakra',
    subtitle: 'Wo nkɔmmɔ ne w’akontaabuo nyinaa wɔ bammɔ mu. Mia aseɛ ha na san kɔ GioStex mu.',
    backBtn: 'San kɔ App no mu',
  },
};

function getFriendlyCopy() {
  if (typeof window === 'undefined') return FRIENDLY_COPY.en;
  try {
    const raw =
      localStorage.getItem('gio_auth_lang') ||
      localStorage.getItem('preferredLanguage') ||
      navigator.language ||
      'en';
    const code = String(raw).toLowerCase().split('-')[0];
    return FRIENDLY_COPY[code] || FRIENDLY_COPY.en;
  } catch {
    return FRIENDLY_COPY.en;
  }
}

function isDomMutationGlitch(error) {
  const msg = String(error?.message || error || '');
  return (
    error?.name === 'NotFoundError' ||
    msg.includes('insertBefore') ||
    msg.includes('removeChild')
  );
}

function isStaleChunkError(error) {
  const msg = String(error?.message || error || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk') ||
    msg.includes('ChunkLoadError')
  );
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      recoveryKey: 0,
      autoRecoveredOnce: false,
    };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    // 1. Auto-recover silently from benign DOM node mutations (e.g. browser extensions / translate)
    if (isDomMutationGlitch(error) && !this.state.autoRecoveredOnce) {
      this.setState((prev) => ({
        hasError: false,
        autoRecoveredOnce: true,
        recoveryKey: prev.recoveryKey + 1,
      }));
      return;
    }

    // 2. Auto-reload once if a lazy route chunk changed after a new deployment
    if (isStaleChunkError(error) && typeof window !== 'undefined') {
      try {
        if (!sessionStorage.getItem('gio_chunk_autoreload')) {
          sessionStorage.setItem('gio_chunk_autoreload', '1');
          window.location.reload();
          return;
        }
      } catch (_) {}
    }
  }

  handleBackToApp = () => {
    try {
      sessionStorage.removeItem('gio_chunk_autoreload');
    } catch (_) {}

    // First try clean in-place recovery; if already attempted, navigate cleanly to app root
    if (!this.state.autoRecoveredOnce) {
      this.setState((prev) => ({
        hasError: false,
        autoRecoveredOnce: true,
        recoveryKey: prev.recoveryKey + 1,
      }));
      return;
    }

    const hasSession = (() => {
      try {
        return Boolean(localStorage.getItem('token'));
      } catch {
        return false;
      }
    })();
    window.location.assign(hasSession ? '/home' : '/');
  };

  render() {
    if (this.state.hasError) {
      const copy = getFriendlyCopy();
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            background: 'radial-gradient(circle at top, #172033 0%, #0b0f19 70%)',
            color: '#f8fafc',
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          }}
        >
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(245, 158, 11, 0.28)',
              borderRadius: '24px',
              padding: '36px 28px',
              maxWidth: '380px',
              width: '100%',
              boxShadow: '0 24px 48px rgba(0, 0, 0, 0.45)',
            }}
          >
            <img
              src="/icons/icon-192x192.png"
              alt="GioStex"
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '16px',
                objectFit: 'cover',
                marginBottom: '16px',
                boxShadow: '0 8px 20px rgba(0, 0, 0, 0.35)',
              }}
            />

            <h2
              style={{
                margin: '0 0 10px 0',
                fontSize: '1.28rem',
                fontWeight: 700,
                letterSpacing: '-0.01em',
              }}
            >
              {copy.title}
            </h2>

            <p
              style={{
                margin: '0 0 24px 0',
                fontSize: '0.92rem',
                color: '#cbd5e1',
                lineHeight: 1.55,
              }}
            >
              {copy.subtitle}
            </p>

            <button
              type="button"
              onClick={this.handleBackToApp}
              style={{
                width: '100%',
                background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '999px',
                padding: '13px 22px',
                fontWeight: 700,
                fontSize: '0.96rem',
                cursor: 'pointer',
                boxShadow: '0 8px 20px rgba(245, 158, 11, 0.35)',
              }}
            >
              {copy.backBtn}
            </button>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.recoveryKey}>{this.props.children}</React.Fragment>;
  }
}
