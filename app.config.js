/**
 * Two store apps from this one codebase (Expo "app variants"):
 *
 *   APP_VARIANT=customer (default) → "Loomodex"          com.loomodex.app      customers, sellers, customer service
 *   APP_VARIANT=drivers            → "Loomodex Drivers"  com.loomodex.drivers  drivers, logistics managers, partner managers
 *
 * app.json holds the customer app's config; this file only overrides what differs for the
 * Drivers app. The variant is also exposed at runtime as `extra.appVariant` (src/appVariant.ts).
 *
 * Builds:   eas build -p android --profile preview            (Loomodex)
 *           eas build -p android --profile drivers-preview    (Loomodex Drivers)
 */
const fs = require('fs');
const path = require('path');

/** EAS project of Loomodex Drivers (owner fhdlkhn). Paste the id printed by `eas init`. */
const DRIVERS_EAS_PROJECT_ID = process.env.DRIVERS_EAS_PROJECT_ID || '3d1ca04e-8652-422f-a1d3-a37131c1e22e';

/** Navy behind the Drivers icon artwork: splash + adaptive-icon background match it. */
const DRIVERS_ICON_BG = '#000639';

const exists = (p) => fs.existsSync(path.join(__dirname, p));
/** Use the Drivers-specific asset when it exists, else the shared one. */
const asset = (driversFile, fallback) => (exists(driversFile) ? driversFile : fallback);

module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT === 'drivers' ? 'drivers' : 'customer';
  if (variant === 'customer') {
    return { ...config, extra: { ...config.extra, appVariant: 'customer' } };
  }

  const plugins = (config.plugins || []).map((p) => {
    const name = Array.isArray(p) ? p[0] : p;
    if (name === 'expo-location') {
      return ['expo-location', {
        locationWhenInUsePermission:
          "Loomodex Drivers utilise votre position pendant les livraisons : navigation vers le magasin et le client, et suivi en direct par l'équipe logistique et le client.",
        // Background sharing during a delivery (screen locked / Google Maps / Waze open):
        // src/backgroundLocation.ts — Android foreground service with a visible notification.
        locationAlwaysAndWhenInUsePermission:
          "Pendant une livraison, Loomodex Drivers partage votre position avec le client et l'équipe logistique, même quand vous utilisez Google Maps ou Waze. Le partage s'arrête à la fin de la livraison.",
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        isIosBackgroundLocationEnabled: true,
      }];
    }
    if (name === 'expo-image-picker') {
      return ['expo-image-picker', {
        photosPermission: 'Loomodex Drivers accède à vos photos pour votre photo de profil.',
        cameraPermission: "Loomodex Drivers utilise l'appareil photo pour votre photo de profil.",
        microphonePermission: false,
      }];
    }
    if (name === 'expo-splash-screen') {
      return ['expo-splash-screen', {
        ...(Array.isArray(p) ? p[1] : {}),
        image: asset('./assets/drivers/splash-icon.png', './assets/splash-icon.png'),
        ...(exists('./assets/drivers/splash-icon.png') ? { backgroundColor: DRIVERS_ICON_BG } : {}),
      }];
    }
    return p;
  });

  const androidGoogle = asset('./google-services.drivers.json', null);
  const iosGoogle = asset('./GoogleService-Info.drivers.plist', null);

  return {
    ...config,
    name: 'Loomodex Drivers',
    slug: 'loomodex-drivers',
    scheme: 'loomodexdrivers',
    icon: asset('./assets/drivers/icon.png', config.icon),
    ios: {
      ...config.ios,
      bundleIdentifier: 'com.loomodex.drivers',
      associatedDomains: [],
      icon: asset('./assets/drivers/ios-icon.png', config.ios.icon),
      ...(iosGoogle ? { googleServicesFile: iosGoogle } : { googleServicesFile: undefined }),
    },
    android: {
      ...config.android,
      package: 'com.loomodex.drivers',
      intentFilters: [],
      permissions: Array.from(new Set([...(config.android.permissions || []),
        'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_LOCATION'])),
      adaptiveIcon: {
        ...config.android.adaptiveIcon,
        foregroundImage: asset('./assets/drivers/android-icon-foreground.png', config.android.adaptiveIcon.foregroundImage),
        ...(exists('./assets/drivers/android-icon-foreground.png') ? { backgroundColor: DRIVERS_ICON_BG } : {}),
      },
      ...(androidGoogle ? { googleServicesFile: androidGoogle } : { googleServicesFile: undefined }),
    },
    plugins,
    // Product links (loomodex.com/app/…) belong to the customer app only.
    extra: {
      ...config.extra,
      appVariant: 'drivers',
      eas: DRIVERS_EAS_PROJECT_ID ? { projectId: DRIVERS_EAS_PROJECT_ID } : {},
    },
  };
};
