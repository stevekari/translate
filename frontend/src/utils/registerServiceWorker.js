export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  const registerNow = async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
      registration.update().catch(() => {});
    } catch {
      // Ignore registration errors in restricted preview frames
    }
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    registerNow();
  } else {
    window.addEventListener('DOMContentLoaded', registerNow, { once: true });
  }
}
