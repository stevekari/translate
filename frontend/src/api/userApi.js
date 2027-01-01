import api from './axios';

export function getAllUsers() {
  return api.get('/users/all').then((res) => res.data);
}

/**
 * Open People Discovery (Facebook "People You May Know" / Telegram "New on GioStex").
 * Falls back gracefully to broad search queries if connected to an older un-restarted backend.
 */
export async function discoverUsers({ includeFriends = false, limit = 40 } = {}) {
  try {
    const res = await api.get('/users/discover', { params: { includeFriends, limit } });
    if (Array.isArray(res.data)) {
      return res.data;
    }
  } catch (err) {
    if (err?.response?.status === 404 || err?.response?.status === 500) {
      const probes = await Promise.allSettled(
        ['a', 'e', 'i', 'o', 'u'].map((v) => searchUsers(v))
      );
      const byId = new Map();
      for (const p of probes) {
        if (p.status === 'fulfilled' && Array.isArray(p.value)) {
          for (const u of p.value) {
            const uid = u?.id || u?.userId;
            if (uid && !byId.has(String(uid))) {
              byId.set(String(uid), u);
            }
          }
        }
      }
      return Array.from(byId.values()).slice(0, limit);
    }
    throw err;
  }
  return [];
}

export function searchUsers(query) {
  return api.get('/users/search', { params: { query } }).then((res) => res.data);
}

export function getMe() {
  return api.get('/users/me').then((res) => res.data);
}

export function getUserProfile(userId) {
  return api.get(`/users/${userId}/profile`).then((res) => res.data);
}

export function getMutualFriends(userId) {
  return api.get(`/users/${userId}/mutual-friends`).then((res) => res.data);
}

export function getFriendBirthdays() {
  return api.get('/users/birthdays').then((res) => res.data);
}

export function getPresenceMap() {
  return api.get('/users/presence').then((res) => res.data);
}

export function updateProfile(payload) {
  return api.put('/users/me', payload).then((res) => res.data);
}

export function deleteAccount(payload) {
  let body = {};
  if (typeof payload === 'string') {
    if (payload.trim().toUpperCase() === 'DELETE' || payload.includes('@')) {
      body = { confirmation: payload };
    } else {
      body = { password: payload };
    }
  } else if (payload && typeof payload === 'object') {
    body = payload;
  }
  return api.delete('/users/me', { data: body }).then((res) => res.data);
}

export function deleteUser(userId) {
  return api
    .delete(`/users/${userId}`)
    .then((res) => res.data)
    .catch((err) => {
      // If 404, the user account is already removed/unexisting in backend DB
      if (err.response?.status === 404) {
        return { message: 'User already removed from server', deletedUserId: userId };
      }
      throw err;
    });
}

export function deleteUserByUsername(username) {
  return api
    .delete(`/users/by-username/${encodeURIComponent(username)}`)
    .then((res) => res.data)
    .catch((err) => {
      if (err.response?.status === 404) {
        return { message: 'User already removed from server', deletedUsername: username };
      }
      throw err;
    });
}

export function cleanDuplicateUsers() {
  return api.post('/users/clean-duplicates').then((res) => res.data);
}

export function blockUser(userId) {
  return api.post(`/users/block/${userId}`).then((res) => res.data);
}

export function unblockUser(userId) {
  return api.post(`/users/unblock/${userId}`).then((res) => res.data);
}

export function getBlockedUsers() {
  return api.get('/users/blocked').then((res) => res.data);
}

export function checkIsBlocked(userId) {
  return api.get(`/users/is-blocked/${userId}`).then((res) => res.data);
}
