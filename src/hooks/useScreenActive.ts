import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

/**
 * True while this screen is the visible one AND the app is in the foreground.
 * Polling loops (order tracking, chats, maps) gate on it so they stop when the user opens
 * another screen on top or puts the app in the background, and restart (with an immediate
 * refresh) when the screen comes back.
 */
export function useScreenActive(): boolean {
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return focused && appActive;
}
