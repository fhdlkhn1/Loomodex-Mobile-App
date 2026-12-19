import { Alert, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { driverApi } from './api/delivery';
import { IS_DRIVERS_APP } from './appVariant';
import { t } from './i18n';

/**
 * Driver position sent to the server in the BACKGROUND during a delivery (Loomodex Drivers only):
 * screen locked, or the driver navigating in Google Maps / Waze. Android shows the permanent
 * notification "Loomodex · Livraison en cours" while it runs (foreground service).
 *
 * The task must be defined at module load (imported from index.ts), before the app renders.
 * Not available in Expo Go: there the foreground GPS watch (useLivePosition) keeps working.
 */
export const DRIVER_LOCATION_TASK = 'lmx-driver-location';

let lastSent = 0;

if (!TaskManager.isTaskDefined(DRIVER_LOCATION_TASK)) {
  TaskManager.defineTask(DRIVER_LOCATION_TASK, async ({ data, error }) => {
    if (error) return;
    const locs = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
    const last = locs && locs[locs.length - 1];
    if (!last) return;
    // At most one request every 3 s (the OS may deliver batches).
    const now = Date.now();
    if (now - lastSent < 3000) return;
    lastSent = now;
    try { await driverApi.updateLocation(last.coords.latitude, last.coords.longitude, last.coords.heading ?? 0); } catch {}
  });
}

const inExpoGo = Constants.appOwnership === 'expo';
let askedThisSession = false;

/** Background updates possible in this build (drivers app, not Expo Go). */
export const backgroundLocationSupported = IS_DRIVERS_APP && !inExpoGo;

/**
 * Start background sharing for the current delivery. Asks once per launch for "Allow all the time"
 * (explained first). Without it, only the foreground watch is used — nothing breaks.
 */
export async function startDriverBackgroundLocation(): Promise<boolean> {
  if (!backgroundLocationSupported) return false;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(DRIVER_LOCATION_TASK)) return true;
    const fg = await Location.getForegroundPermissionsAsync();
    if (fg.status !== 'granted') return false;
    let bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted' && bg.canAskAgain && !askedThisSession) {
      askedThisSession = true;
      const go = await new Promise<boolean>(res => Alert.alert(
        t('Suivi pendant la livraison'),
        Platform.OS === 'android'
          ? t('Pour que le client vous suive même quand vous utilisez Google Maps ou Waze, choisissez « Toujours autoriser » pour la localisation.')
          : t('Pour que le client vous suive même quand vous utilisez Google Maps ou Waze, autorisez la localisation « Toujours ».'),
        [{ text: t('Plus tard'), style: 'cancel', onPress: () => res(false) }, { text: t('Continuer'), onPress: () => res(true) }],
      ));
      if (go) bg = await Location.requestBackgroundPermissionsAsync();
    }
    if (bg.status !== 'granted') return false;
    await Location.startLocationUpdatesAsync(DRIVER_LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 3000,
      distanceInterval: 8,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.AutomotiveNavigation,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: t('Loomodex · Livraison en cours'),
        notificationBody: t('Votre position est partagée avec le client pendant la livraison.'),
        notificationColor: '#1E6BFF',
      },
    });
    return true;
  } catch {
    return false;
  }
}

/** Stop background sharing (no active delivery left). */
export async function stopDriverBackgroundLocation(): Promise<void> {
  if (!backgroundLocationSupported) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(DRIVER_LOCATION_TASK)) await Location.stopLocationUpdatesAsync(DRIVER_LOCATION_TASK);
  } catch {}
}
