function isPrivateOrLocalHost(hostname) {
  if (!hostname) return false;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.local')) {
    return true;
  }
  // RFC 1918 LAN IPv4 ranges (different devices on Wi-Fi / hotspot)
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  return false;
}

const DEV_FRONTEND_PORTS = new Set(['5173', '5174', '4173', '3000', '3001']);

export function getApiBaseUrl() {
  if (typeof window === 'undefined') return '';

  // 1. Explicit environment variable override
  if (import.meta.env?.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '');
  }

  const { protocol, hostname, port, origin } = window.location;

  // 2. Local / LAN Wi-Fi development: route Vite dev server ports to Spring Boot port 10000 on the SAME host/IP
  if (isPrivateOrLocalHost(hostname)) {
    if (port === '10000' || (!port && protocol === 'https:')) {
      return origin;
    }
    if (DEV_FRONTEND_PORTS.has(port) || hostname === 'localhost' || hostname === '127.0.0.1') {
      return `${protocol}//${hostname}:10000`;
    }
    return origin;
  }

  // 3. Mobile hybrid app (Capacitor / Cordova) or static Firebase Hosting frontend
  if (
    origin.startsWith('capacitor://') ||
    origin.startsWith('ionic://') ||
    hostname.endsWith('.web.app') ||
    hostname.endsWith('.firebaseapp.com')
  ) {
    return 'https://giochat-nd1e.onrender.com';
  }

  // 4. Production web / PWA on Firebase or a custom domain.
  // The backend remains a separate Render service; never send API or WebSocket
  // traffic to the static Firebase Hosting origin.
  return 'https://giochat-nd1e.onrender.com';
}

export function getWsUrl() {
  const base = getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}/ws`;
}

export function getNativeWsUrl() {
  const base = getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  const wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  return `${wsBase}/ws-native`;
}

export function resolveBackendUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  return `${getApiBaseUrl()}${url}`;
}
