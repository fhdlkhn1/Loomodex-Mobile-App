import React, { useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, Alert, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { LMX, sans } from '../theme';
import { Icon } from '../Icon';
import { API_BASE, ApiError } from '../api/client';
import { t, getLanguage } from '../i18n';

/** Package photo kinds (theme inc/order-photos.php). */
export type PhotoKind = 'pickup_seller' | 'pickup_driver' | 'delivery';

/** Photo state sent with driver / vendor orders. */
export interface PhotoState { required: boolean; done: Record<PhotoKind, boolean> }

const LABEL: Record<PhotoKind, string> = {
  pickup_seller: 'Photo du colis (ramassage)',
  pickup_driver: 'Photo du colis (ramassage)',
  delivery: 'Photo de preuve de livraison',
};
const HELP: Record<PhotoKind, string> = {
  pickup_seller: 'Obligatoire avant de valider le ramassage : photographiez le colis remis au livreur.',
  pickup_driver: 'Obligatoire avant « Je suis arrivé » : photographiez le colis que vous avez récupéré.',
  delivery: 'Obligatoire avant le code du client : photographiez le colis remis au client.',
};

/** Upload one photo (multipart) with the phone's position when available. */
export async function uploadPackagePhoto(orderId: number, kind: PhotoKind, uri: string): Promise<PhotoState | null> {
  const token = await AsyncStorage.getItem('lmx_token');
  const form = new FormData();
  // @ts-ignore — React Native FormData file shape
  form.append('photo', { uri, name: `${kind}-${orderId}-${Date.now()}.jpg`, type: 'image/jpeg' });
  form.append('kind', kind);
  try {
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
    if (last) { form.append('lat', String(last.coords.latitude)); form.append('lng', String(last.coords.longitude)); }
  } catch {}
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/orders/${orderId}/photo`, {
      method: 'POST',
      headers: { Authorization: token ? `Bearer ${token}` : '', Accept: 'application/json', 'Accept-Language': getLanguage() },
      body: form,
    });
  } catch {
    throw new ApiError(t('Connexion au serveur impossible. Vérifiez votre connexion internet.'), 0, 'network');
  }
  const raw = await res.text();
  let data: any = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {
    throw new ApiError(t('Erreur serveur ({status}). Veuillez réessayer.', { status: res.status }), res.status, 'server');
  }
  if (!res.ok) throw new ApiError(data?.message || t('Une erreur est survenue. Veuillez réessayer.'), res.status, 'api', data?.code);
  return (data?.photos as PhotoState) ?? null;
}

/**
 * "Take the photo" card: opens the camera, uploads, then shows "Photo enregistrée".
 * Shown only while the photo is required and missing.
 */
export function PackagePhotoCard({ orderId, kind, done, onDone }: { orderId: number; kind: PhotoKind; done: boolean; onDone: (s: PhotoState | null) => void }) {
  const [busy, setBusy] = useState(false);
  const take = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t('Appareil photo'), t("Autorisez l'appareil photo pour prendre la photo du colis."), [
        { text: t('Annuler'), style: 'cancel' }, { text: t('Paramètres'), onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ quality: 0.6, allowsEditing: false, exif: false });
    if (r.canceled || !r.assets?.[0]?.uri) return;
    setBusy(true);
    try {
      const s = await uploadPackagePhoto(orderId, kind, r.assets[0].uri);
      onDone(s);
    } catch (e: any) {
      Alert.alert(t('Erreur'), e?.message || t('Une erreur est survenue. Veuillez réessayer.'));
    } finally { setBusy(false); }
  };
  if (done) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: LMX.emeraldSoft, borderRadius: 10, padding: 10 }}>
        <Icon name="checkCircle" size={16} color={LMX.emerald} />
        <Text style={{ flex: 1, fontSize: 12.5, fontFamily: sans(600), color: LMX.emerald }}>{t(LABEL[kind])} · {t('enregistrée')}</Text>
      </View>
    );
  }
  return (
    <Pressable onPress={take} disabled={busy} accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, backgroundColor: LMX.navy }}>
      <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
        {busy ? <ActivityIndicator color="#fff" /> : <Icon name="camera" size={20} color="#fff" />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontFamily: sans(700), color: '#fff' }}>{busy ? t('Envoi…') : t(LABEL[kind])}</Text>
        <Text style={{ fontSize: 11.5, color: '#fff', opacity: 0.8, marginTop: 2 }}>{t(HELP[kind])}</Text>
      </View>
    </Pressable>
  );
}
