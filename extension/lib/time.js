// Wall-clock rules for passes. All times are epoch milliseconds.

export const MINUTE = 60_000;
export const WARNING = MINUTE;
export const PRESET_MINUTES = [5, 10, 15, 30];
export const MAX_MINUTES = 60;

// Small backwards clock corrections are normal. A larger jump ends the pass,
// so setting the clock back cannot stretch it.
const CLOCK_SLACK = MINUTE;

export const isValidMinutes = (m) => Number.isInteger(m) && m >= 1 && m <= MAX_MINUTES;

export const createPass = (minutes, now) => ({ startedAt: now, endsAt: now + minutes * MINUTE, minutes, warned: minutes === 1 });

export const isActive = (pass, now) => Boolean(pass) && now < pass.endsAt && now >= pass.startedAt - CLOCK_SLACK;

export const needsWarning = (pass, now) => isActive(pass, now) && !pass.warned && pass.endsAt - now <= WARNING;

export const elapsed = (pass, now) => Math.min(Math.max(now - pass.startedAt, 0), pass.endsAt - pass.startedAt);

/** Toolbar badge: seconds during the first minute, then whole minutes. */
export function badgeText(pass, now) {
  const seconds = Math.floor(elapsed(pass, now) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m`;
}

/** Popup: 4:07 */
export function clockText(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Local calendar day, so the count starts over at local midnight. */
export function dayKey(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
