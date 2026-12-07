/**
 * Returns true if today (in the user's local calendar) matches the user's birthDate (MM-DD).
 * Falls back to the server-computed `birthdayToday` flag only when `birthDate` is missing.
 */
export function isBirthdayToday(user) {
  if (!user) return false;
  const dateStr = typeof user.birthDate === 'string' ? user.birthDate.trim() : '';
  if (dateStr.length >= 10) {
    const match = dateStr.slice(0, 10).match(/^\d{4}-(\d{2})-(\d{2})$/);
    if (match) {
      const month = Number(match[1]);
      const day = Number(match[2]);
      const now = new Date();
      return now.getMonth() + 1 === month && now.getDate() === day;
    }
  }
  return Boolean(user.birthdayToday);
}
