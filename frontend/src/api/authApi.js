import api from './axios';

export function register(username, email, password, displayName, avatarUrl) {
  return api.post('/auth/register', { username, email, password, displayName, avatarUrl }).then((res) => res.data);
}

export function login(username, password) {
  return api.post('/auth/login', { username, password }).then((res) => res.data);
}

export function requestPasswordReset(email) {
  return api.post('/auth/password-reset/request', { email }).then((res) => res.data);
}

export function confirmPasswordReset(email, code, newPassword) {
  return api.post('/auth/password-reset/confirm', { email, code, newPassword }).then((res) => res.data);
}

export function loginWithGoogleApi(googleUserData) {
  return api.post('/auth/google', googleUserData).then((res) => res.data);
}

export function checkDeletedAccount(email, username) {
  return api.get('/auth/check-deleted', { params: { email, username } }).then((res) => res.data);
}
