import { useCallback, useEffect, useRef, useState } from 'react';
import { CaseMessage } from '../api/products';
import { locale } from '../i18n';
import { useScreenActive } from './useScreenActive';

const POLL_MS = 5000;

/**
 * Live conversation of a store request (customer ↔ Customer Service, or CS ↔ representative).
 * Loads the whole thread once, then polls only newer messages (?after=<last id>) every 5 s
 * while the screen is visible and the app is in the foreground.
 *   load(after?)  fetches the thread (after = 0 → everything)
 *   post(body)    sends a message; the server answers with the whole thread
 */
export function useCaseChat(
  key: string,
  load: (after?: number) => Promise<{ messages: CaseMessage[] }>,
  post: (body: string) => Promise<{ messages: CaseMessage[] }>,
  enabled = true,
) {
  const [messages, setMessages] = useState<CaseMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const lastId = useRef(0);
  const active = useScreenActive();
  const loadRef = useRef(load);
  loadRef.current = load;

  const replace = useCallback((list: CaseMessage[]) => {
    setMessages(list);
    lastId.current = list.reduce((m, x) => Math.max(m, x.id), 0);
  }, []);

  const reload = useCallback(async () => {
    try {
      const r = await loadRef.current(0);
      replace(r.messages ?? []);
      setError(null);
    } catch (e) { setError(e); }
    finally { setLoading(false); }
  }, [replace]);

  // Whole thread when the conversation (case / channel) changes.
  useEffect(() => {
    if (!enabled) return;
    lastId.current = 0;
    setMessages([]);
    setLoading(true);
    reload();
  }, [key, enabled, reload]);

  // Only newer messages while the screen is visible.
  useEffect(() => {
    if (!enabled || !active) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await loadRef.current(lastId.current);
        const fresh = (r.messages ?? []).filter(m => m.id > lastId.current);
        if (!alive || !fresh.length) return;
        lastId.current = fresh.reduce((m, x) => Math.max(m, x.id), lastId.current);
        setMessages(prev => {
          const seen = new Set(prev.map(m => m.id));
          return [...prev, ...fresh.filter(m => !seen.has(m.id))];
        });
      } catch {}
    };
    const i = setInterval(tick, POLL_MS);
    return () => { alive = false; clearInterval(i); };
  }, [key, enabled, active]);

  const send = useCallback(async (body: string) => {
    const r = await post(body);
    replace(r.messages ?? []);
  }, [post, replace]);

  return { messages, loading, error, reload, send };
}

/** Message time: "14:05" today, "3 déc. 14:05" before (server sends ISO 8601 UTC with Z). */
export function chatTime(at: string): string {
  const d = new Date(at);
  if (isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' })} ${time}`;
}
