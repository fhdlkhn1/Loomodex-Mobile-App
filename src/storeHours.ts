import { OfferStore, StoreClosure } from './api/products';
import { t, locale } from './i18n';

/**
 * Store business hours on the device — the same rule as the plugin (lmx_store_is_open_at), so the
 * customer / agent is told before sending. The server still checks and refuses on its own.
 */
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

type Hours = OfferStore['hours'];

/** Error message when the store is closed at that date (Y-m-d) / time (HH:MM), else null. */
export function storeClosedMessage(hours: Hours | undefined, closures: StoreClosure[] | undefined, date: string, time = ''): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return null;
  const shown = `${m[3]}/${m[2]}/${m[1]}`;
  const c = (closures ?? []).find(x => x.date === date.trim());
  if (c) return t('La boutique est exceptionnellement fermée le {d}. Choisissez une autre date.', { d: shown + (c.label ? ` (${c.label})` : '') });
  if (!hours) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(d.getTime())) return null;
  const dow = (d.getUTCDay() + 6) % 7; // 0 = Monday
  const day = hours[DAYS[dow]];
  if (!day) return null;
  const dayName = d.toLocaleDateString(locale(), { weekday: 'long', timeZone: 'UTC' });
  if (day.closed) return t('La boutique est fermée le {d}. Choisissez une autre date.', { d: dayName });
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!tm) return null;
  const hhmm = `${tm[1].padStart(2, '0')}:${tm[2]}`;
  if (day.slots.some(([o, cl]) => hhmm >= o && hhmm < cl)) return null;
  return t("Cet horaire est en dehors des heures d'ouverture. Le {d}, la boutique est ouverte : {h}.", {
    d: dayName, h: day.slots.map(([o, cl]) => `${o}–${cl}`).join(', '),
  });
}

/** Closures from today on, for display under the date field. */
export function upcomingClosures(closures: StoreClosure[] | undefined, max = 5): StoreClosure[] {
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return (closures ?? []).filter(c => c.date >= ymd).slice(0, max);
}

// ── Pickers / hours card helpers ────────────────────────────────

export type DayKey = typeof DAYS[number];
export const DAY_KEYS: readonly DayKey[] = DAYS;
/** French day names (source strings for t()), Monday first. */
export const DAY_NAMES_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * "Now" on the store's clock. Stores keep their hours in site time (Conakry = UTC, no DST), the
 * same clock the server checks against, so the UTC date/time is used rather than the phone's zone.
 */
export function storeNow(d = new Date()): { ymd: string; hhmm: string; dow: number } {
  return {
    ymd: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    hhmm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    dow: (d.getUTCDay() + 6) % 7,
  };
}

/** 0 = Monday … 6 = Sunday for a Y-m-d date. */
export function ymdDow(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** True when the store does not take appointments that day (weekly closed day or exceptional closure). */
export function isDayClosed(hours: Hours | undefined, closures: StoreClosure[] | undefined, ymd: string): boolean {
  if ((closures ?? []).some(c => c.date === ymd)) return true;
  const day = hours?.[DAYS[ymdDow(ymd)]];
  return !!day && (day.closed || !day.slots?.length);
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fromMin = (n: number) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

/**
 * 30-minute start times the store accepts on that day (start >= opening and < closing, the
 * server's rule). No structured hours → a generic 08:00–19:30 day. Times already past today are left out.
 */
export function daySlots(hours: Hours | undefined, closures: StoreClosure[] | undefined, ymd: string, step = 30): string[] {
  if (!ymd || isDayClosed(hours, closures, ymd)) return [];
  const day = hours?.[DAYS[ymdDow(ymd)]];
  const ranges: [string, string][] = day?.slots?.length ? day.slots : [['08:00', '20:00']];
  const now = storeNow();
  const out: string[] = [];
  for (const [o, c] of ranges) {
    const start = Math.ceil(toMin(o) / step) * step;
    for (let m = start; m < toMin(c); m += step) {
      const s = fromMin(m);
      if (ymd === now.ymd && s <= now.hhmm) continue;
      if (!out.includes(s)) out.push(s);
    }
  }
  return out.sort();
}

/** Open right now (store clock)? null when the store has no structured hours. */
export function isOpenNow(hours: Hours | undefined, closures: StoreClosure[] | undefined): boolean | null {
  if (!hours) return null;
  const now = storeNow();
  if ((closures ?? []).some(c => c.date === now.ymd)) return false;
  const day = hours[DAYS[now.dow]];
  if (!day || day.closed) return false;
  return day.slots.some(([o, c]) => now.hhmm >= o && now.hhmm < c);
}

/** "05/12/2026" from "2026-12-05". */
export function ymdShown(ymd: string): string {
  return ymd ? ymd.split('-').reverse().join('/') : '';
}
