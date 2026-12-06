export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  // Register immediately so Chrome PWA installability (beforeinstallprompt) fires right away
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      console.log('SW registered successfully:', reg.scope);
    })
    .catch((err) => {
      console.error('SW registration failed:', err);
    });
}

