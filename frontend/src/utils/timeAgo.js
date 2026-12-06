import { useEffect, useState } from 'react';

export function parseDateSafe(dateInput) {
  if (dateInput == null || dateInput === '') return null;
  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return isNaN(d.getTime()) ? null : d;
  }
  if (Array.isArray(dateInput) && dateInput.length >= 3) {
    const [y, m, d, hh = 0, mm = 0, ss = 0, ns = 0] = dateInput;
    const utcDate = new Date(Date.UTC(y, (m || 1) - 1, d || 1, hh, mm, ss, Math.floor((ns || 0) / 1e6)));
    return isNaN(utcDate.getTime()) ? null : utcDate;
  }
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d+$/.test(trimmed)) {
      const d = new Date(Number(trimmed));
      return isNaN(d.getTime()) ? null : d;
    }
    const needsUtcSuffix =
      /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed) &&
      !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    const normalized = needsUtcSuffix ? `${trimmed.replace(' ', 'T')}Z` : trimmed;
    const d = new Date(normalized);
    return isNaN(d.getTime()) ? null : d;
  }
  const fallback = new Date(dateInput);
  return isNaN(fallback.getTime()) ? null : fallback;
}

export function useRelativeTimeTick(intervalMs = 30000) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return tick;
}

function isSameCalendarDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isYesterdayCalendarDay(target, now) {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return isSameCalendarDay(target, yesterday);
}

export function formatTimeAgo(dateInput) {
  const date = parseDateSafe(dateInput);
  if (!date) return null;

  const now = new Date();
  const diffInSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));

  if (diffInSeconds < 45) {
    return 'just now';
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `${diffInMinutes}m ago`;
  }

  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const diffInHours = Math.floor(diffInMinutes / 60);

  if (isSameCalendarDay(date, now)) {
    return `today at ${timeStr}`;
  }

  if (isYesterdayCalendarDay(date, now)) {
    return `yesterday at ${timeStr}`;
  }

  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) {
    const weekday = date.toLocaleDateString([], { weekday: 'short' });
    return `${weekday} at ${timeStr}`;
  }

  if (date.getFullYear() === now.getFullYear()) {
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
  }

  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatLastSeenText(isOnline, lastSeenDate, customStatus) {
  if (isOnline) {
    if (customStatus === 'busy') return 'Busy (Do Not Disturb)';
    return 'Active now (Online)';
  }
  const date = parseDateSafe(lastSeenDate);
  if (!date) return 'Offline';

  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  const clockStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (diffMins < 1) {
    return `Offline · Last seen just now (${clockStr})`;
  }
  if (diffMins < 60) {
    return `Offline · Last seen ${diffMins}m ago (${clockStr})`;
  }
  if (isSameCalendarDay(date, now)) {
    return `Offline · Today at ${clockStr} (${diffHours}h ago)`;
  }
  if (isYesterdayCalendarDay(date, now)) {
    return `Offline · Yesterday at ${clockStr}`;
  }
  if (diffDays < 7) {
    const weekday = date.toLocaleDateString([], { weekday: 'short' });
    return `Offline · ${weekday} at ${clockStr} (${diffDays}d ago)`;
  }
  const monthDay = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
  return `Inactive ${diffDays}d · Last seen ${monthDay} at ${clockStr}`;
}

export function formatJoinedDate(dateInput) {
  const date = parseDateSafe(dateInput);
  if (!date) return 'Joined recently';
  const monthName = date.toLocaleDateString('en-US', { month: 'long' });
  const year = date.getFullYear();
  return `Joined ${monthName} ${year}`;
}

export function getUserActivitySummary(isOnline, lastSeen, customStatus) {
  if (isOnline) {
    if (customStatus === 'busy') {
      return {
        statusText: 'Busy (Do Not Disturb)',
        badgeClass: 'busy',
        isRecent: true,
        label: '🟡 Busy',
        color: '#f59e0b',
        warning: 'This user is currently online (Busy).'
      };
    }
    return {
      statusText: 'Active now (Online)',
      badgeClass: 'online',
      isRecent: true,
      label: '🟢 Active now',
      color: '#10b981',
      warning: '⚠️ This user is currently ONLINE and using the app right now!'
    };
  }

  const date = parseDateSafe(lastSeen);
  if (date) {
    const now = new Date();
    const diffMs = Math.max(0, now.getTime() - date.getTime());
    const diffMinutes = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    const clockStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const monthDay = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    const monthDayYear = date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

    if (diffMinutes < 1) {
      return {
        statusText: `Offline · Last seen just now (${clockStr})`,
        badgeClass: 'recent',
        isRecent: true,
        label: `🕒 Just now · ${clockStr}`,
        color: '#10b981',
        warning: `Last active just now at ${clockStr}.`
      };
    }

    if (diffMinutes < 60) {
      return {
        statusText: `Offline · Last seen ${diffMinutes}m ago (${clockStr})`,
        badgeClass: 'recent',
        isRecent: true,
        label: `🕒 ${diffMinutes}m ago · ${clockStr}`,
        color: '#10b981',
        warning: `Last active ${diffMinutes}m ago at ${clockStr}.`
      };
    }

    if (isSameCalendarDay(date, now)) {
      return {
        statusText: `Offline · Last seen today at ${clockStr} (${diffHours}h ago)`,
        badgeClass: 'recent',
        isRecent: true,
        label: `🕒 Today · ${clockStr}`,
        color: '#10b981',
        warning: `Offline since today at ${clockStr} (${diffHours}h ago).`
      };
    }

    if (isYesterdayCalendarDay(date, now)) {
      return {
        statusText: `Offline · Last seen yesterday at ${clockStr}`,
        badgeClass: 'recent',
        isRecent: true,
        label: `🕒 Yesterday · ${clockStr}`,
        color: '#f59e0b',
        warning: `Offline since yesterday at ${clockStr}.`
      };
    }

    if (diffDays < 7) {
      const weekday = date.toLocaleDateString([], { weekday: 'short' });
      return {
        statusText: `Inactive ${diffDays} day${diffDays > 1 ? 's' : ''} · Last seen ${weekday} at ${clockStr}`,
        badgeClass: 'recent',
        isRecent: true,
        label: `🕒 Inactive ${diffDays}d · ${weekday}`,
        color: '#f59e0b',
        warning: `Inactive for ${diffDays} day${diffDays > 1 ? 's' : ''} (${weekday} at ${clockStr}).`
      };
    }

    if (diffDays < 30) {
      return {
        statusText: `Inactive ${diffDays} days · Last active ${monthDay} at ${clockStr}`,
        badgeClass: 'inactive',
        isRecent: false,
        label: `⚪ Inactive ${diffDays}d · ${monthDay}`,
        color: '#94a3b8',
        warning: `Inactive for ${diffDays} days (last active ${monthDay} at ${clockStr}).`
      };
    }

    const months = Math.floor(diffDays / 30);
    if (months < 12) {
      return {
        statusText: `Inactive ${months} month${months > 1 ? 's' : ''} · Last active ${monthDayYear}`,
        badgeClass: 'inactive',
        isRecent: false,
        label: `⚪ Inactive ${months}mo · ${monthDay}`,
        color: '#94a3b8',
        warning: `Inactive for ${months} month${months > 1 ? 's' : ''} (last active ${monthDayYear}).`
      };
    }

    const years = Math.floor(diffDays / 365);
    return {
      statusText: `Inactive ${years} year${years > 1 ? 's' : ''} · Last active ${monthDayYear}`,
      badgeClass: 'inactive',
      isRecent: false,
      label: `⚪ Inactive ${years}y`,
      color: '#94a3b8',
      warning: `Inactive for ${years} year${years > 1 ? 's' : ''} (last active ${monthDayYear}).`
    };
  }

  return {
    statusText: 'Offline · No recent activity recorded',
    badgeClass: 'inactive',
    isRecent: false,
    label: '⚪ Offline',
    color: '#94a3b8',
    warning: 'This account has no recorded activity yet.'
  };
}


