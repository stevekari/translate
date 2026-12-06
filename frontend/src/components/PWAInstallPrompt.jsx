import { useState, useEffect } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import gcLogo from '../assets/giostex-logo.jpeg';
import '../styles/pwa.css';

export default function PWAInstallPrompt() {
  const { isStandalone, isIOS, isAndroid, hasPrompt, installApp } = usePWAInstall();
  const [showPrompt, setShowPrompt] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  useEffect(() => {
    if (isStandalone) {
      setShowPrompt(false);
      return;
    }

    const dismissed = sessionStorage.getItem('giochat_pwa_dismissed') || sessionStorage.getItem('tranchat_pwa_dismissed');
    if (dismissed) return;

    // Show floating banner automatically on iOS / Android / whenever native beforeinstallprompt is ready
    if (hasPrompt) {
      setShowPrompt(true);
      return;
    }

    if (isIOS || isAndroid) {
      const timer = setTimeout(() => {
        setShowPrompt(true);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [isStandalone, hasPrompt, isIOS, isAndroid]);

  useEffect(() => {
    const handleOpenModal = () => {
      setShowGuideModal(true);
    };
    window.addEventListener('open-pwa-install-modal', handleOpenModal);
    return () => window.removeEventListener('open-pwa-install-modal', handleOpenModal);
  }, []);

  if (isStandalone && !showGuideModal) return null;

  const handleInstallClick = async () => {
    const res = await installApp();
    if (res?.success) {
      setShowPrompt(false);
      setShowGuideModal(false);
      sessionStorage.setItem('giochat_pwa_dismissed', '1');
    } else if (res?.outcome === 'dismissed') {
      setShowPrompt(false);
    } else {
      // Only show guide modal if native browser install is unavailable (e.g. iOS Safari or non-HTTPS dev host)
      setShowGuideModal(true);
    }
  };

  const handleDismiss = () => {
    setShowPrompt(false);
    sessionStorage.setItem('giochat_pwa_dismissed', '1');
  };

  return (
    <>
      {showPrompt && !showGuideModal && (
        <div className="pwa-floating-bar" role="banner">
          <div className="pwa-floating-left">
            <img src={gcLogo} alt="GioStex" className="pwa-floating-icon" />
            <div className="pwa-floating-info">
              <span className="pwa-floating-title">Install GioStex App</span>
              <span className="pwa-floating-subtitle">Open straight to chats from your home screen</span>
            </div>
          </div>

          <div className="pwa-floating-actions">
            <button type="button" className="pwa-btn-install" onClick={handleInstallClick}>
              <i className="fa-solid fa-download"></i> Install
            </button>
            <button
              type="button"
              className="pwa-btn-close"
              onClick={handleDismiss}
              aria-label="Close"
            >
              &times;
            </button>
          </div>
        </div>
      )}

      {showGuideModal && (
        <div className="pwa-modal-overlay" onClick={() => setShowGuideModal(false)}>
          <div className="pwa-modal-card" onClick={(e) => e.stopPropagation()}>
            <button
              className="pwa-modal-close"
              onClick={() => setShowGuideModal(false)}
              aria-label="Close"
            >
              &times;
            </button>

            <div className="pwa-modal-header">
              <img src={gcLogo} alt="GioStex" className="pwa-modal-logo" />
              <h3>Install GioStex on Your Device</h3>
              <p>Add GioStex directly to your home screen or desktop for the best experience.</p>
            </div>

            {hasPrompt ? (
              <div className="pwa-modal-direct">
                <p>Click below to install instantly:</p>
                <button type="button" className="pwa-modal-btn-install" onClick={handleInstallClick}>
                  <i className="fa-solid fa-download"></i> Install GioStex Now
                </button>
              </div>
            ) : isIOS ? (
              <div className="pwa-modal-steps">
                <div className="pwa-step-item">
                  <span className="pwa-step-num">1</span>
                  <div className="pwa-step-text">
                    Tap the <strong>Share</strong> button <i className="fa-solid fa-arrow-up-from-bracket" style={{ color: '#f59e0b' }}></i> in the Safari toolbar.
                  </div>
                </div>
                <div className="pwa-step-item">
                  <span className="pwa-step-num">2</span>
                  <div className="pwa-step-text">
                    Scroll down and tap <strong>Add to Home Screen</strong> <i className="fa-regular fa-square-plus" style={{ color: '#fbbf24' }}></i>.
                  </div>
                </div>
                <div className="pwa-step-item">
                  <span className="pwa-step-num">3</span>
                  <div className="pwa-step-text">
                    Tap <strong>Add</strong> in the top-right corner to finish.
                  </div>
                </div>
              </div>
            ) : (
              <div className="pwa-modal-steps">
                <div className="pwa-step-item">
                  <span className="pwa-step-num">1</span>
                  <div className="pwa-step-text">
                    Tap the <strong>three dots menu</strong> <i className="fa-solid fa-ellipsis-vertical"></i> in Chrome or your browser.
                  </div>
                </div>
                <div className="pwa-step-item">
                  <span className="pwa-step-num">2</span>
                  <div className="pwa-step-text">
                    Select <strong>Install App</strong> or <strong>Add to Home screen</strong> <i className="fa-solid fa-download" style={{ color: '#f59e0b' }}></i>.
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              className="pwa-modal-done-btn"
              onClick={() => setShowGuideModal(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
