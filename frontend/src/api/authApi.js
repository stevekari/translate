import api from './axios';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isServerStartupNetworkError(err) {
  const status = err?.response?.status;
  return (
    !err?.response ||
    err?.message === 'Network Error' ||
    err?.code === 'ERR_NETWORK' ||
    err?.code === 'ECONNABORTED' ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

export function extractAuthErrorMessage(err, fallbackMsg) {
  const data = err?.response?.data;
  if (typeof data === 'string' && data.trim() && !data.trim().startsWith('<!')) {
    return data.trim();
  }
  if (data && typeof data === 'object') {
    const serverMsg = data.message || data.error;
    if (serverMsg && String(serverMsg).trim()) return String(serverMsg).trim();
  }
  if (isServerStartupNetworkError(err)) {
    return 'Connection to server failed. Please make sure the backend server is running and try again.';
  }
  return err?.message || fallbackMsg;
}

async function postWithWakeupRetry(url, payload, maxAttempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await api.post(url, payload, { timeout: 15000 });
      return res.data;
    } catch (err) {
      lastError = err;
      if (!isServerStartupNetworkError(err) || attempt === maxAttempts) {
        throw err;
      }
      // Give starting / waking server a brief moment before retrying
      await api.get('/auth/health', { timeout: 6000 }).catch(() => {});
      await sleep(attempt * 1500);
    }
  }
  throw lastError;
}

export function register(username, email, password, displayName, avatarUrl, phoneNumber) {
  return postWithWakeupRetry('/auth/register', { username, email, password, displayName, avatarUrl, phoneNumber });
}

export function login(username, password) {
  return postWithWakeupRetry('/auth/login', { username, password });
}

export function requestPasswordReset(email) {
  return api.post('/auth/password-reset/request', { email }).then((res) => res.data);
}

export function confirmPasswordReset(email, code, newPassword) {
  return api.post('/auth/password-reset/confirm', { email, code, newPassword }).then((res) => res.data);
}

export function loginWithGoogleApi(googleUserData) {
  return postWithWakeupRetry('/auth/google', googleUserData);
}

export function loginWithFirebaseApi(payload) {
  return postWithWakeupRetry('/auth/firebase-login', payload);
}

export function recoverWithFirebaseApi(payload) {
  return postWithWakeupRetry('/auth/firebase-recover', payload);
}

export function checkDeletedAccount(email, username) {
  return api.get('/auth/check-deleted', { params: { email, username } }).then((res) => res.data);
}
