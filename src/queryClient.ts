import { QueryClient, focusManager } from '@tanstack/react-query';
import { AppState } from 'react-native';

// Shared server-state cache for the app. Sensible mobile defaults:
// data stays fresh 2 min (no refetch), cached 30 min, 1 retry.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      gcTime: 1000 * 60 * 30,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// React Native has no window focus events: tie React Query's "focused" state to the app
// state, so refetchInterval polls pause while the app is in the background.
focusManager.setEventListener(handleFocus => {
  const sub = AppState.addEventListener('change', s => handleFocus(s === 'active'));
  return () => sub.remove();
});
