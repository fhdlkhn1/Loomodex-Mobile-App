import { useEffect } from 'react';
import { Linking, Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import { get } from './api/client';
import { IS_DRIVERS_APP } from './appVariant';

/**
 * Product links shared from the app (theme inc/app-links.php):
 *   https://loomodex.com/app/p/{id}  (Android App Links / iOS Universal Links)
 *   loomodex://p/{id}                (fallback page "Open in the app")
 * open the product. On the very first launch after installing from such a link, the product is
 * recovered from the Google Play install referrer (Android) or GET /deferred-link (iPhone) and
 * opened once the splash / onboarding screens are done.
 */
const DEFERRED_FLAG = 'lmx_deferred_link_checked';

export function productIdFromUrl(url?: string | null): number | null {
  if (!url) return null;
  const m = url.match(/(?:\/app\/p\/|loomodex:\/\/p\/)(\d+)/i);
  return m ? Number(m[1]) : null;
}

export function DeepLinkHandler() {
  const nav = useNavigation<any>();

  useEffect(() => {
    if (IS_DRIVERS_APP) return;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    // Open the product once the app is past its start screens (max ~60 s).
    const openWhenReady = (pid: number) => {
      if (timer) clearInterval(timer);
      let tries = 0;
      timer = setInterval(() => {
        tries++;
        const state = nav.getState?.();
        const current = state?.routes?.[state.index ?? 0]?.name;
        if (!alive || tries > 120) { if (timer) clearInterval(timer); return; }
        if (current && !['Splash', 'Onboarding'].includes(current)) {
          if (timer) clearInterval(timer);
          nav.navigate('ProductDetail', { productId: pid });
        }
      }, 500);
    };

    (async () => {
      const initial = productIdFromUrl(await Linking.getInitialURL().catch(() => null));
      if (initial) { openWhenReady(initial); await AsyncStorage.setItem(DEFERRED_FLAG, '1').catch(() => {}); return; }
      // Deferred link: only on the first launch after installing.
      if (await AsyncStorage.getItem(DEFERRED_FLAG).catch(() => '1')) return;
      await AsyncStorage.setItem(DEFERRED_FLAG, '1').catch(() => {});
      let pid: number | null = null;
      try {
        if (Platform.OS === 'android') {
          const ref = await Application.getInstallReferrerAsync();
          const m = String(ref || '').match(/lmx_product=(\d+)/);
          if (m) pid = Number(m[1]);
        }
        if (!pid) {
          const r = await get<{ product_id: number }>('/deferred-link');
          if (r?.product_id) pid = Number(r.product_id);
        }
      } catch {}
      if (pid && alive) openWhenReady(pid);
    })();

    const sub = Linking.addEventListener('url', ({ url }) => {
      const pid = productIdFromUrl(url);
      if (pid) nav.navigate('ProductDetail', { productId: pid });
    });
    return () => { alive = false; if (timer) clearInterval(timer); sub.remove(); };
  }, [nav]);

  return null;
}
