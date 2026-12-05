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
