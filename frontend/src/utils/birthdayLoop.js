import { getFriendBirthdays } from '../api/userApi';

// Version 1 Real-Friends Birthday Loop & Morning Local Notification Scheduler
// Strictly real accepted GioStex friends only — ZERO static/sample birthdays.
// Friends set their own birthday in Settings (visible only to accepted friends).

export const READY_BIRTHDAY_MESSAGES = [
  'Happy birthday, {name}. Wishing you good health, peace, and success in this new year.',
  'Happy birthday, my friend. May this year bring you closer to everything you are working for.',
  'Enjoy your special day, {name}. Thank you for being a good friend.',
  'Happy birthday. I pray this new age opens good doors for you.',
];

const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function storageKey(base, userId) {
  return `${base}_${userId || 'guest'}`;
}

// Purge any legacy static/starter keys from earlier session builds
export function purgeLegacyStaticBirthdays(userId) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(storageKey('gio_v1_bday_friends', userId));
    localStorage.removeItem(storageKey('gio_v1_bday_seeded', userId));
    localStorage.removeItem(storageKey('gio_v1_bday_walls', userId));
    localStorage.removeItem('gio_v1_bday_friends_guest');
    localStorage.removeItem('gio_v1_bday_seeded_guest');
    localStorage.removeItem('gio_v1_bday_walls_guest');
  } catch {}
}

export function formatReadyMessage(template, friendName = 'my friend') {
  const cleanFirst = String(friendName || 'my friend').trim().split(/\s+/)[0] || 'my friend';
  return String(template || '').replace(/\{name\}/gi, cleanFirst);
}

// Per-friend saved message & sent status map keyed by real friend userId
export function loadFriendWishDrafts(userId) {
  if (typeof window === 'undefined') return {};
  purgeLegacyStaticBirthdays(userId);
  try {
    const raw = localStorage.getItem(storageKey('gio_real_bday_drafts', userId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveFriendWishDraft(userId, friendUserId, patch) {
  if (typeof window === 'undefined' || !friendUserId) return {};
  const map = loadFriendWishDrafts(userId);
  const key = String(friendUserId);
  map[key] = {
    ...(map[key] || {}),
    ...patch,
  };
  try {
    localStorage.setItem(storageKey('gio_real_bday_drafts', userId), JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('gio-birthdays-updated'));
  } catch {}
  return map;
}

export function parseBirthDateString(birthDateStr) {
  if (typeof birthDateStr !== 'string' || birthDateStr.trim().length < 10) return null;
  const match = birthDateStr.trim().slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const yearNum = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!month || month < 1 || month > 12 || !day || day < 1 || day > 31) return null;
  return {
    birthYear: yearNum >= 1905 ? yearNum : null,
    month,
    day,
  };
}

export function computeDaysUntilBirthday(month, day, refDate = new Date()) {
  const m = Number(month);
  const d = Number(day);
  if (!m || !d) return 999;

  const todayMidnight = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  let candidate = new Date(refDate.getFullYear(), m - 1, d);
  if (m === 2 && d === 29 && candidate.getMonth() !== 1) {
    candidate = new Date(refDate.getFullYear(), 1, 28);
  }

  if (candidate < todayMidnight) {
    const nextYear = refDate.getFullYear() + 1;
    candidate = new Date(nextYear, m - 1, d);
    if (m === 2 && d === 29 && candidate.getMonth() !== 1) {
      candidate = new Date(nextYear, 1, 28);
    }
  }

  const diffMs = candidate.getTime() - todayMidnight.getTime();
  return Math.round(diffMs / 86400000);
}

export function formatBirthdayShortDate(month, day) {
  const mIdx = Math.max(0, Math.min(11, Number(month || 1) - 1));
  return `${MONTH_NAMES_SHORT[mIdx]} ${Number(day || 1)}`;
}

export function formatUpcomingWhen(daysUntil, month, day) {
  const datePart = formatBirthdayShortDate(month, day);
  if (daysUntil === 0) return `Today • ${datePart}`;
  if (daysUntil === 1) return `Tomorrow • ${datePart}`;
  return `In ${daysUntil} days • ${datePart}`;
}

export function computeTurningAge(birthYear, daysUntil = 0, refDate = new Date()) {
  const yr = Number(birthYear);
  if (!yr || yr < 1905 || yr > refDate.getFullYear()) return null;
  const targetDate = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + daysUntil);
  const age = targetDate.getFullYear() - yr;
  return age > 0 && age < 130 ? age : null;
}

/**
 * Builds enriched birthday entries strictly from real accepted GioStex friends
 * who have set their own birthDate in Settings.
 */
export function buildRealFriendBirthdays(acceptedFriends = [], draftsMap = {}, refDate = new Date()) {
  const seenIds = new Set();
  const results = [];
  const currentYear = refDate.getFullYear();

  acceptedFriends.forEach((u) => {
    const uid = u?.id || u?.userId;
    if (!uid) return;
    const idStr = String(uid);
    if (seenIds.has(idStr)) return;

    const parts = parseBirthDateString(u.birthDate);
    if (!parts) return;
    seenIds.add(idStr);

    const draft = draftsMap[idStr] || {};
    const savedMessage = typeof draft.savedMessage === 'string' ? draft.savedMessage : '';
    const isSentThisYear = Number(draft.sentYear) === Number(currentYear);
    const status = isSentThisYear
      ? 'sent'
      : savedMessage.trim().length > 0
      ? 'ready'
      : 'empty';

    const daysUntil = computeDaysUntilBirthday(parts.month, parts.day, refDate);
    const turningAge = computeTurningAge(parts.birthYear, daysUntil, refDate);
    const name = u.displayName || u.username || 'Friend';

    results.push({
      id: idStr,
      userId: uid,
      rawUser: u,
      name,
      username: u.username || '',
      avatarUrl: u.avatarUrl || '',
      month: parts.month,
      day: parts.day,
      birthYear: parts.birthYear,
      daysUntil,
      turningAge,
      savedMessage,
      status, // 'ready' | 'empty' | 'sent'
      sentVia: isSentThisYear ? draft.sentVia || null : null,
      shortDate: formatBirthdayShortDate(parts.month, parts.day),
      whenLabel: formatUpcomingWhen(daysUntil, parts.month, parts.day),
    });
  });

  results.sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name));
  return results;
}

// ============================================================================
// Morning Local Notification (Default 9:00 AM local time — real friends only)
// ============================================================================

export function getMorningReminderSettings(userId) {
  if (typeof window === 'undefined') {
    return { enabled: true, hour: 9, minute: 0 };
  }
  try {
    const raw = localStorage.getItem(storageKey('gio_v1_bday_morning_cfg', userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        enabled: parsed.enabled !== false,
        hour: typeof parsed.hour === 'number' ? parsed.hour : 9,
        minute: typeof parsed.minute === 'number' ? parsed.minute : 0,
      };
    }
  } catch {}
  return { enabled: true, hour: 9, minute: 0 };
}

export function saveMorningReminderSettings(userId, cfg) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(storageKey('gio_v1_bday_morning_cfg', userId), JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent('gio-birthdays-updated'));
  } catch {}
}

export async function requestMorningNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'default';
  }
}

export function fireBirthdayLocalAlert(friend, options = { force: false, userId: null }) {
  if (typeof window === 'undefined' || !friend) return false;
  const now = new Date();
  const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const firedKey = storageKey(`gio_real_bday_notified_${dateStamp}_${friend.id}`, options.userId);

  if (!options.force) {
    try {
      if (localStorage.getItem(firedKey) === '1') return false;
      localStorage.setItem(firedKey, '1');
    } catch {}
  }

  const hasSaved = typeof friend.savedMessage === 'string' && friend.savedMessage.trim().length > 0;
  const bodyText = hasSaved
    ? `Your saved birthday wish for ${friend.name} is ready to send!`
    : `Today is your friend ${friend.name}'s birthday — tap to wish them Happy Birthday!`;

  window.dispatchEvent(
    new CustomEvent('giochat-notification', {
      detail: {
        type: 'BIRTHDAY_REMINDER',
        senderName: `🎂 ${friend.name}`,
        senderAvatarUrl: friend.avatarUrl || null,
        message: bodyText,
      },
    })
  );

  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const notif = new Notification(`🎂 Friend's Birthday Today: ${friend.name}`, {
        body: bodyText,
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-192x192.png',
        tag: `gio-bday-${friend.id}-${dateStamp}`,
      });
      notif.onclick = () => {
        try {
          window.focus();
          if (window.location.pathname !== '/home') {
            window.location.assign('/home');
          }
        } catch {}
      };
    } catch {}
  }

  return true;
}

export function startMorningBirthdayScheduler(userId) {
  if (typeof window === 'undefined') return () => {};
  purgeLegacyStaticBirthdays(userId);

  const checkMorningBirthdays = async () => {
    if (!userId || userId === 'guest') return;
    let hasToken = false;
    try {
      hasToken = Boolean(localStorage.getItem('token'));
    } catch {}
    if (!hasToken) return;

    const cfg = getMorningReminderSettings(userId);
    if (!cfg.enabled) return;

    const now = new Date();
    const minutesNow = now.getHours() * 60 + now.getMinutes();
    const targetMinutes = (cfg.hour || 9) * 60 + (cfg.minute || 0);
    if (minutesNow < targetMinutes) return;

    try {
      const serverFriends = await getFriendBirthdays();
      const drafts = loadFriendWishDrafts(userId);
      const list = buildRealFriendBirthdays(serverFriends || [], drafts, now);
      const todaysPending = list.filter((f) => f.daysUntil === 0 && f.status !== 'sent');
      todaysPending.forEach((friend) => {
        fireBirthdayLocalAlert(friend, { force: false, userId });
      });
    } catch {}
  };

  const initialTimer = window.setTimeout(checkMorningBirthdays, 2200);
  const intervalId = window.setInterval(checkMorningBirthdays, 60000);

  return () => {
    window.clearTimeout(initialTimer);
    window.clearInterval(intervalId);
  };
}
