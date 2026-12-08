/**
 * Family Connection & Language Profiles Service
 * Supports familial relationships, honorifics, Family Groups,
 * Birthday Reminders, and Family Announcements.
 */

const STORAGE_KEY = 'giochat_family_profiles';
const GROUPS_STORAGE_KEY = 'giochat_family_groups';
const ANNOUNCEMENTS_STORAGE_KEY = 'giochat_family_announcements';

export const FAMILY_ROLES = [
  { id: 'grandmother', label: 'Grandmother', icon: 'fa-solid fa-person-cane', tone: 'Respectful / Formal', isFamily: true, defaultCall: 'voice' },
  { id: 'grandfather', label: 'Grandfather', icon: 'fa-solid fa-person-cane', tone: 'Respectful / Formal', isFamily: true, defaultCall: 'voice' },
  { id: 'mother', label: 'Mother', icon: 'fa-solid fa-person-dress', tone: 'Respectful / Loving', isFamily: true, defaultCall: 'voice' },
  { id: 'father', label: 'Father', icon: 'fa-solid fa-person', tone: 'Respectful / Warm', isFamily: true, defaultCall: 'voice' },
  { id: 'elder', label: 'Elder / Aunt / Uncle', icon: 'fa-solid fa-award', tone: 'Formal / Honorific', isFamily: true, defaultCall: 'voice' },
  { id: 'child', label: 'Child / Kid', icon: 'fa-solid fa-child', tone: 'Simple / Encouraging', isFamily: true, defaultCall: 'video' },
  { id: 'sibling', label: 'Brother / Sister', icon: 'fa-solid fa-user-group', tone: 'Casual / Friendly', isFamily: true, defaultCall: 'video' },
  { id: 'partner', label: 'Partner / Spouse', icon: 'fa-solid fa-heart', tone: 'Affectionate', isFamily: true, defaultCall: 'video' },
  { id: 'friend', label: 'Friend', icon: 'fa-solid fa-face-smile', tone: 'Standard', isFamily: false, defaultCall: 'voice' },
];

export const DEFAULT_FAMILY_GROUPS = [
  { id: 'spain-ghana', name: 'Spain ↔ Ghana Family', emoji: '🌍' },
  { id: 'parents-elders', name: 'Parents & Elders', emoji: '💛' },
  { id: 'siblings-cousins', name: 'Siblings & Cousins', emoji: '🏡' },
];

export function getFamilyProfiles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getFriendFamilyProfile(friendId) {
  if (!friendId) return null;
  const profiles = getFamilyProfiles();
  return profiles[String(friendId)] || null;
}

export function saveFriendFamilyProfile(friendId, profileData) {
  if (!friendId) return null;
  const profiles = getFamilyProfiles();
  const prev = profiles[String(friendId)] || {};
  profiles[String(friendId)] = {
    ...prev,
    ...profileData,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
  } catch (e) {
    console.error('Failed to save family profile', e);
  }
  return profiles[String(friendId)];
}

export function getFamilyGroups() {
  try {
    const raw = localStorage.getItem(GROUPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_FAMILY_GROUPS;
}

export function addFamilyGroup(name, emoji = '👨‍👩‍👧‍👦') {
  const cleanName = String(name || '').trim();
  if (!cleanName) return getFamilyGroups();
  const current = getFamilyGroups();
  const id = `grp-${Date.now().toString(36)}`;
  const next = [...current, { id, name: cleanName, emoji }];
  try {
    localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function getDaysUntilBirthday(birthdayStr) {
  if (!birthdayStr || typeof birthdayStr !== 'string') return null;
  const parts = birthdayStr.split('-').map((n) => parseInt(n, 10));
  let month;
  let day;
  if (parts.length === 3) {
    [, month, day] = parts;
  } else if (parts.length === 2) {
    [month, day] = parts;
  } else {
    return null;
  }
  if (!month || !day || Number.isNaN(month) || Number.isNaN(day)) return null;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let nextBday = new Date(today.getFullYear(), month - 1, day);
  if (nextBday < today) {
    nextBday = new Date(today.getFullYear() + 1, month - 1, day);
  }
  return Math.round((nextBday.getTime() - today.getTime()) / 86400000);
}

export function getFamilyAnnouncements() {
  try {
    const raw = localStorage.getItem(ANNOUNCEMENTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFamilyAnnouncement({ title, message, groupId, groupName, recipientsCount }) {
  const current = getFamilyAnnouncements();
  const entry = {
    id: `ann-${Date.now()}`,
    title: String(title || 'Family Announcement').trim(),
    message: String(message || '').trim(),
    groupId: groupId || 'all',
    groupName: groupName || 'All Family',
    recipientsCount: recipientsCount || 0,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...current].slice(0, 30);
  try {
    localStorage.setItem(ANNOUNCEMENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}
