import { useState, useEffect, useCallback } from 'react';

function checkStandaloneMode() {
  if (typeof window === 'undefined') return false;
  if (window.__gioIsInstalled) return true;
  const isStandaloneMedia =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
    window.matchMedia?.('(display-mode: minimal-ui)')?.matches;
  const isIosStandalone = window.navigator?.standalone === true;
  const isTwa = typeof document !== 'undefined' && document.referrer?.startsWith('android-app://');
  return Boolean(isStandaloneMedia || isIosStandalone || isTwa);
}

function detectIosDevice() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua);
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isIOS || isIPadOS;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(
    () => (typeof window !== 'undefined' ? window.__gioInstallPrompt || null : null)
  );
  const [isInstalled, setIsInstalled] = useState(() => {
    if (checkStandaloneMode()) return true;
    if (typeof window !== 'undefined' && window.__gioInstallPrompt) {
      try {
        localStorage.removeItem('gio_pwa_installed');
      } catch (_) {}
      return false;
    }
    try {
      return localStorage.getItem('gio_pwa_installed') === '1';
    } catch (_) {
      return false;
    }
  });
  const [installing, setInstalling] = useState(false);
  const [quickTip, setQuickTip] = useState(null); // null | 'ios' | 'addressbar'

  const isIos = detectIosDevice();

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncPrompt = () => {
      if (window.__gioInstallPrompt) {
        try {
          localStorage.removeItem('gio_pwa_installed');
        } catch (_) {}
        setIsInstalled(false);
        setDeferredPrompt(window.__gioInstallPrompt);
      }
    };

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      window.__gioInstallPrompt = e;
      syncPrompt();
    };

    const handleInstalled = () => {
      window.__gioInstallPrompt = null;
      window.__gioIsInstalled = true;
      setDeferredPrompt(null);
      setIsInstalled(true);
      setInstalling(false);
      setQuickTip(null);
      try {
        localStorage.setItem('gio_pwa_installed', '1');
      } catch (_) {}
    };

    syncPrompt();

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('gio-pwa-ready', syncPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('gio-pwa-installed', handleInstalled);

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayChange = (ev) => {
      if (ev.matches) handleInstalled();
    };
    mediaQuery?.addEventListener?.('change', handleDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('gio-pwa-ready', syncPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('gio-pwa-installed', handleInstalled);
      mediaQuery?.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  const waitBrieflyForPrompt = () =>
    new Promise((resolve) => {
      if (typeof window === 'undefined') {
        resolve(null);
        return;
      }
      if (window.__gioInstallPrompt) {
        resolve(window.__gioInstallPrompt);
        return;
      }
      let settled = false;
      const onReady = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener('gio-pwa-ready', onReady);
        resolve(window.__gioInstallPrompt || null);
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener('gio-pwa-ready', onReady);
        resolve(window.__gioInstallPrompt || null);
      }, 900);
      window.addEventListener('gio-pwa-ready', onReady, { once: true });
    });

  const triggerInstall = useCallback(async () => {
    if (isInstalled || installing) return { outcome: 'already-installed' };

    setInstalling(true);
    try {
      let promptEvent = deferredPrompt || (typeof window !== 'undefined' ? window.__gioInstallPrompt : null);
      if (!promptEvent && !isIos) {
        promptEvent = await waitBrieflyForPrompt();
      }

      if (promptEvent && typeof promptEvent.prompt === 'function') {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice.catch(() => ({ outcome: 'dismissed' }));
        if (choice?.outcome === 'accepted') {
          window.__gioInstallPrompt = null;
          setDeferredPrompt(null);
          setIsInstalled(true);
          setQuickTip(null);
          try {
            localStorage.setItem('gio_pwa_installed', '1');
          } catch (_) {}
          return { outcome: 'accepted' };
        }
        window.__gioInstallPrompt = null;
        setDeferredPrompt(null);
        return { outcome: 'dismissed' };
      }

      // iPhone/iPad Safari or browsers without native prompt event: show 1-line visual badge (zero complicated menus)
      const tipType = isIos ? 'ios' : 'addressbar';
      setQuickTip(tipType);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gio-pwa-open-banner'));
      }
      return { outcome: tipType };
    } finally {
      setInstalling(false);
    }
  }, [deferredPrompt, installing, isInstalled, isIos]);

  const clearQuickTip = useCallback(() => setQuickTip(null), []);

  return {
    isInstalled,
    canDirectInstall: Boolean(deferredPrompt),
    isIos,
    installing,
    quickTip,
    clearQuickTip,
    triggerInstall,
  };
}
