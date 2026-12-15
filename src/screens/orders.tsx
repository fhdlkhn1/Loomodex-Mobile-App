import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, Alert, Linking, RefreshControl } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '../queryClient';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useScreenActive } from '../hooks/useScreenActive';
import { LMX, FONT, sans, mono, fr } from '../theme';
import { IMG, PRODUCTS } from '../data';
import { Icon } from '../Icon';
import { Screen, AppBar, IconBtn, Button, Price, Chip, SummaryRow, SettingRow, MapVisual, Field } from '../components';
import { LiveMap, MapLegend, PIN_COLOR } from '../components/LiveMap';
import { ordersApi, Order, OrderTracking } from '../api/orders';
import type { TrackedOrder } from '../api/orders';
import { t, tServer, locale } from '../i18n';
import { useAuth } from '../context/AuthContext';
import { friendlyError, isApiError } from '../api/client';
import { ErrorState } from '../components/StateViews';
import { FeeBreakdown, Notice } from '../components/FeeBreakdown';
import { AddressChangeModal } from '../components/AddressChangeModal';

function HelpTile({ icon, title, onPress }: { icon: any; title: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, backgroundColor: LMX.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: LMX.border, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={16} color={LMX.ink} /></View>
      <Text style={{ flex: 1, fontSize: 13, fontFamily: sans(600) }}>{title}</Text>
      <Icon name="chevR" size={14} color={LMX.ink50} />
    </Pressable>
  );
}

export function ScreenOrderSuccess() {
  const nav   = useNavigation<any>();
  const route = useRoute<any>();
  const orderId: number | undefined     = route.params?.orderId;
  const orderNumber: string | undefined = route.params?.orderNumber;
  const guestEmail: string              = route.params?.guestEmail ?? '';
  const claimKey: string | undefined    = route.params?.claimKey;

  const { isLoggedIn, claimOrder } = useAuth();
  // Offer account creation only to guests (not already signed in)
  const [showAccount, setShowAccount] = useState(!isLoggedIn);
  const [acctEmail, setAcctEmail]     = useState(guestEmail);
  const [acctPass, setAcctPass]       = useState('');
  const [acctBusy, setAcctBusy]       = useState(false);
  const [acctDone, setAcctDone]       = useState(false);

  const createAccount = async () => {
    if (!orderId) return;
    if (acctPass.trim().length < 6) { Alert.alert(t('Mot de passe'), t('Au moins 6 caractères.')); return; }
    setAcctBusy(true);
    try {
      await claimOrder(orderId, acctPass.trim(), acctEmail.trim() || undefined, claimKey);
      setAcctDone(true);
    } catch (e: any) {
      Alert.alert(t('Création du compte'), friendlyError(e, t('Impossible de créer le compte.')));
    } finally {
      setAcctBusy(false);
    }
  };

  return (
    <Screen footer={
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button variant="ghost" size="lg" style={{ flex: 1 }} onPress={() => nav.navigate('Main')}>{t('Continuer')}</Button>
        {/* Order detail needs an account; guests get public tracking (by order number) */}
        <Button variant="accent" size="lg" style={{ flex: 1 }}
          onPress={() => isLoggedIn
            ? nav.navigate('OrderDetails', { orderId })
            : nav.navigate('TrackEntry', { number: (orderNumber ?? '').replace(/^#/, '') })}>
          {isLoggedIn ? t('Voir la commande') : t('Suivre la commande')}
        </Button>
      </View>
    }>
      <AppBar left={<IconBtn icon="close" onPress={() => nav.navigate('Main')} />} />
      <View style={{ paddingHorizontal: 28, paddingTop: 30, alignItems: 'center' }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: LMX.emeraldSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={42} color={LMX.emerald} />
        </View>
        <Text style={{ fontFamily: FONT.display, fontSize: 34, marginTop: 24, color: LMX.ink }}>{t('Commande passée !')}</Text>
        <Text style={{ marginTop: 12, fontSize: 14, lineHeight: 21, color: LMX.ink70, textAlign: 'center', maxWidth: 280 }}>
          {t("Votre commande est en cours de préparation. Nous vous notifierons dès qu'elle est en route.")}
        </Text>
        {!isLoggedIn && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, backgroundColor: LMX.brandSoft, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
            <Icon name="truck" size={16} color={LMX.brand} />
            <Text style={{ flex: 1, fontSize: 12, color: LMX.brandDeep, lineHeight: 16 }}>
              {guestEmail
                ? t('Gardez votre numéro de commande {n} pour suivre votre colis à tout moment. Un lien de suivi vous est aussi envoyé par SMS et email.', { n: orderNumber ?? '' })
                : t('Gardez votre numéro de commande {n} pour suivre votre colis à tout moment. Un lien de suivi vous est aussi envoyé par SMS.', { n: orderNumber ?? '' })}
            </Text>
          </View>
        )}
      </View>
      <View style={{ paddingHorizontal: 16, paddingTop: 28 }}>
        <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, padding: 18, borderWidth: 1, borderColor: LMX.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <View>
              <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Numéro de commande')}</Text>
              <Text style={{ fontFamily: mono(600), fontSize: 15, marginTop: 4 }}>{orderNumber ?? `#${orderId}`}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Livraison')}</Text>
              <Text style={{ fontSize: 13, fontFamily: sans(600), marginTop: 4 }}>{t('3h–48h · Conakry')}</Text>
            </View>
          </View>
          <View style={{ borderTopWidth: 1, borderColor: LMX.border, borderStyle: 'dashed', paddingTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon name="money" size={16} color={LMX.emerald} />
            <Text style={{ flex: 1, fontSize: 12.5 }}>{t('Paiement à la livraison · Inspectez avant de payer')}</Text>
            <Icon name="shield" size={16} color={LMX.ink50} />
          </View>
        </View>
      </View>
      {/* Guest account creation prompt (matches the website thank-you page) */}
      {showAccount && (
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
          <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, padding: 18, borderWidth: 1, borderColor: LMX.border }}>
            {acctDone ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name="checkCircle" size={20} color={LMX.emerald} />
                <Text style={{ flex: 1, fontSize: 13.5, fontFamily: sans(600), color: LMX.ink }}>{t('Compte créé — vous êtes connecté.')}</Text>
              </View>
            ) : (
              <>
                <Text style={{ fontSize: 14.5, fontFamily: sans(700), color: LMX.ink }}>{t('Créer un compte ?')}</Text>
                <Text style={{ fontSize: 12.5, color: LMX.ink70, lineHeight: 18, marginTop: 5 }}>
                  {t('Suivez vos commandes, enregistrez vos adresses et payez plus vite la prochaine fois.')}
                </Text>
                <View style={{ gap: 10, marginTop: 12 }}>
                  <Field label={t('Email (optionnel)')} value={acctEmail} onChangeText={setAcctEmail} keyboardType="email-address" autoCapitalize="none" />
                  <Field label={t('Choisir un mot de passe')} value={acctPass} onChangeText={setAcctPass} secure />
                  <Button variant="accent" onPress={createAccount} disabled={acctBusy}>
                    {acctBusy ? t('Création…') : t('Créer mon compte')}
                  </Button>
                  <Pressable onPress={() => setShowAccount(false)} style={{ alignItems: 'center', paddingVertical: 4 }}>
                    <Text style={{ fontSize: 12.5, color: LMX.ink50, fontFamily: sans(500) }}>{t('Plus tard')}</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      )}

      {/* OTP delivery verification info (matches the website thank-you page) */}
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <View style={{ backgroundColor: LMX.brandSoft, borderRadius: LMX.r.lg, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="key" size={17} color={LMX.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, fontFamily: sans(700), color: LMX.brandDeep }}>{t('Vérification de la livraison')}</Text>
            <Text style={{ fontSize: 12, color: LMX.ink70, lineHeight: 18, marginTop: 4 }}>
              {t('Quand un livreur est assigné à votre commande, vous recevrez un code de vérification (OTP) par email/SMS. Communiquez ce code au livreur pour confirmer la livraison.')}
            </Text>
          </View>
        </View>
      </View>

      <View style={{ paddingHorizontal: 16, paddingTop: 16, flexDirection: 'row', gap: 10 }}>
        <HelpTile icon="truck" title={t('Suivre')} onPress={() => isLoggedIn
          ? nav.navigate('Tracking', { orderId })
          : nav.navigate('TrackEntry', { number: (orderNumber ?? '').replace(/^#/, '') })} />
        <HelpTile icon="headset" title={t('Aide')} onPress={() => nav.navigate('Help')} />
      </View>
    </Screen>
  );
}

// Customer-facing delivery flow → display step
const TRACK_FLOW: { keys: string[]; label: string }[] = [
  { keys: ['pending'],                        label: 'Commande passée' },
  { keys: ['processing'],                      label: 'Confirmée · en préparation' },
  { keys: ['ready-dispatch'],                  label: 'Confirmée' },
  { keys: ['assigned-driver'],                 label: 'Livreur assigné' },
  { keys: ['out-delivery'],                    label: 'En cours de livraison' },
  { keys: ['driver-arrived', 'otp-pending'],   label: 'Livreur arrivé' },
  { keys: ['otp-verified', 'completed'],       label: 'Livré' },
];

function currentStep(status: string): number {
  const idx = TRACK_FLOW.findIndex(s => s.keys.includes(status));
  return idx === -1 ? 0 : idx;
}

function Timeline({ status }: { status: string }) {
  const current = currentStep(status);
  return (
    <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, borderWidth: 1, borderColor: LMX.border }}>
      {TRACK_FLOW.map((s, i) => {
        const done = i <= current;
        const active = i === current;
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 14, paddingBottom: i === TRACK_FLOW.length - 1 ? 12 : 18 }}>
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: done ? LMX.ink : LMX.surface, borderWidth: done ? 0 : 1.5, borderColor: LMX.border, alignItems: 'center', justifyContent: 'center' }}>
                {done && <Icon name="check" size={9} color="#fff" strokeWidth={2.5} />}
              </View>
              {i < TRACK_FLOW.length - 1 && <View style={{ width: 1.5, flex: 1, backgroundColor: i < current ? LMX.ink : LMX.ink10, marginTop: 2, minHeight: 22 }} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontFamily: active ? sans(600) : sans(500), color: done ? LMX.ink : LMX.ink50 }}>{t(s.label)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

type TrackStep = { status: string; label: string; done: boolean; current: boolean };

/** Timeline driven by the server's tracking_steps (public tracking payload). */
function StepsTimeline({ steps }: { steps: TrackStep[] }) {
  return (
    <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, borderWidth: 1, borderColor: LMX.border }}>
      {steps.map((s, i) => {
        const next = steps[i + 1];
        return (
          <View key={`${s.status}-${i}`} style={{ flexDirection: 'row', gap: 14, paddingBottom: i === steps.length - 1 ? 12 : 18 }}>
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: s.done ? LMX.ink : LMX.surface, borderWidth: s.done ? 0 : 1.5, borderColor: s.current ? LMX.brand : LMX.border, alignItems: 'center', justifyContent: 'center' }}>
                {s.done && <Icon name="check" size={9} color="#fff" strokeWidth={2.5} />}
              </View>
              {i < steps.length - 1 && <View style={{ width: 1.5, flex: 1, backgroundColor: next?.done ? LMX.ink : LMX.ink10, marginTop: 2, minHeight: 22 }} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontFamily: s.current ? sans(700) : sans(500), color: s.done || s.current ? LMX.ink : LMX.ink50 }}>{t(s.label)}</Text>
              {s.current && <Text style={{ fontSize: 11, color: LMX.brand, marginTop: 2, fontFamily: sans(600) }}>{t('Étape actuelle')}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function ScreenTracking() {
  const nav = useNavigation<any>();
  const route = useRoute<any>();
  const { isLoggedIn } = useAuth();
  const preloaded: TrackedOrder | undefined = route.params?.order;
  // Polls only while this screen is visible and the app is in the foreground.
  const active = useScreenActive();
  const contact: string = route.params?.contact ?? '';
  const orderId: number | undefined = route.params?.orderId ?? preloaded?.id;
  // Live tracking (authenticated order + driver position) is for signed-in owners only;
  // guests see the public tracking payload and never hit the account endpoints.
  const live = isLoggedIn && !!orderId;

  const [order, setOrder]   = useState<TrackedOrder | null>(preloaded ?? null);
  const [track, setTrack]   = useState<OrderTracking | null>(null);
  const [loading, setLoad]  = useState(!preloaded);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [eta, setEta]       = useState<{ duration: string; distance: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [newCodeBusy, setNewCodeBusy] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const [onMap, setOnMap] = useState(false);
  // Live delivery: the driver's position is fetched every 4 s (the map glides between fixes).
  const liveNow = !!track?.active;

  // Public payload refresh (guests, or a signed-in user tracking someone else's order)
  const refreshPublic = useCallback(async () => {
    const number = (preloaded?.number ?? order?.number ?? '').replace(/^#/, '');
    if (!number) return;
    try {
      const o = await ordersApi.track(number, contact || undefined);
      setOrder(o);
      setLoadError(null);
    } catch (e) {
      if (!order) setLoadError(e);
    }
  }, [preloaded?.number, order, contact]);

  useEffect(() => {
    let alive = true;
    if (!live) {
      setLoad(false);
      if (!preloaded || !active) return;
      const iv = setInterval(() => { if (alive) refreshPublic(); }, 30000);
      return () => { alive = false; clearInterval(iv); };
    }
    // Not visible: no requests; coming back re-runs this effect, which refreshes at once.
    if (!active) return;
    const fetchOrder = () => ordersApi.get(orderId as number)
      .then(o => { if (alive) { setOrder(o); setLoadError(null); } })
      .catch(e => { if (alive && !preloaded) setLoadError(e); })
      .finally(() => { if (alive) setLoad(false); });
    const fetchTrack = () => ordersApi.tracking(orderId as number)
      .then(tr => { if (alive) setTrack(tr); })
      .catch(() => {});
    fetchOrder();
    fetchTrack();
    // Poll order status (30s) and the live driver position (4s during the delivery, else 15s)
    const t1 = setInterval(fetchOrder, 30000);
    const t2 = setInterval(fetchTrack, liveNow ? 4000 : 15000);
    return () => { alive = false; clearInterval(t1); clearInterval(t2); };
  }, [orderId, live, reloadKey, active, liveNow]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      if (live) {
        const [o, tr] = await Promise.allSettled([ordersApi.get(orderId as number), ordersApi.tracking(orderId as number)]);
        if (o.status === 'fulfilled') setOrder(o.value);
        if (tr.status === 'fulfilled') setTrack(tr.value);
      } else {
        await refreshPublic();
      }
    } finally { setRefreshing(false); }
  };

  // Customer asks for a fresh delivery code (expired / lost): the old one stops working at once.
  const requestNewCode = async () => {
    if (!orderId || newCodeBusy) return;
    setNewCodeBusy(true);
    try {
      const res = await ordersApi.newOtp(orderId);
      try { setTrack(await ordersApi.tracking(orderId)); } catch {}
      Alert.alert(
        t('Nouveau code envoyé'),
        res?.message ? t(res.message) : t("Un nouveau code de livraison a été généré. L'ancien code ne fonctionne plus."),
      );
    } catch (e) {
      let msg = friendlyError(e, t('Impossible de générer un nouveau code. Réessayez dans un instant.'));
      if (isApiError(e) && (e.code === 'rate_limited' || e.status === 429)) {
        const wait = Number(e.data?.retry_after);
        msg = wait > 0 ? t("Un code vient déjà d'être envoyé. Réessayez dans {n} s.", { n: Math.ceil(wait) }) : t("Un code vient déjà d'être envoyé. Réessayez dans un instant.");
      } else if (isApiError(e) && e.code === 'otp_not_needed') {
        msg = t("Cette commande n'a plus besoin de code de livraison.");
      }
      Alert.alert(t('Erreur'), msg);
    } finally { setNewCodeBusy(false); }
  };

  if (loading) {
    return (
      <Screen>
        <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Suivi de commande')} right={<IconBtn icon="headset" onPress={() => nav.navigate('Help')} />} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={LMX.brand} size="large" /></View>
      </Screen>
    );
  }

  if (!order && loadError && !(isApiError(loadError) && loadError.kind === 'notfound')) {
    return (
      <Screen>
        <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Suivi de commande')} right={<IconBtn icon="headset" onPress={() => nav.navigate('Help')} />} />
        <ErrorState message={friendlyError(loadError)} onRetry={() => { setLoad(true); setLoadError(null); setReloadKey(k => k + 1); }} style={{ paddingTop: 80 }} />
      </Screen>
    );
  }

  if (!order) {
    return (
      <Screen>
        <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Suivi de commande')} right={<IconBtn icon="headset" onPress={() => nav.navigate('Help')} />} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Icon name="package" size={48} color={LMX.ink30} />
          <Text style={{ fontSize: 15, color: LMX.ink70 }}>{t('Commande introuvable')}</Text>
          <Button variant="ghost" onPress={() => nav.navigate('TrackEntry')}>{t('Suivre avec un numéro')}</Button>
        </View>
      </Screen>
    );
  }

  const status   = order.status;
  const step     = currentStep(status);
  const failed   = ['cancelled', 'delivery-failed', 'refunded'].includes(status);
  const arrived  = ['driver-arrived', 'otp-pending'].includes(status);
  const delivered= ['otp-verified', 'completed'].includes(status);
  const enRoute  = status === 'out-delivery';
  // Prefer the tracking payload (has the driver as soon as assigned, incl. WhatsApp);
  // fall back to the order's driver field.
  const drvName  = track?.driver?.name  || order.driver?.name  || '';
  const drvPhone = track?.driver?.phone || order.driver?.phone || '';
  const drvAvatar = track?.driver?.avatar || '';
  const drvWa    = track?.driver?.whatsapp || '';
  const drvVehicle = track?.driver?.vehicle || '';
  const hasDriver = !!(drvName || drvPhone);
  const initials = drvName ? drvName.split(' ').map(n => n[0]).join('').slice(0, 2) : '?';
  const liveTracking = !!(track?.active && track.maps_key && track.driver && track.driver.lat != null && track.driver.lng != null);
  const waLink = (num: string) => `https://wa.me/${num.replace(/[^0-9]/g, '')}`;

  const steps = order.tracking_steps ?? [];
  const items = order.items ?? [];

  return (
    <Screen scrollEnabled={!onMap} refreshControl={<RefreshControl enabled={!onMap} refreshing={refreshing} onRefresh={onRefresh} colors={[LMX.brand]} tintColor={LMX.brand} />}>
      <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Suivi de commande')} right={<IconBtn icon="headset" onPress={() => nav.navigate('Help')} />} />

      {/* Driver — photo, name, vehicle, status, call / WhatsApp (top of the screen, Uber-style) */}
      {hasDriver && !delivered && !failed && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
          <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, padding: 12, borderWidth: 1, borderColor: LMX.border, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View>
              {drvAvatar
                ? <ExpoImage source={{ uri: drvAvatar }} style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: LMX.surfaceAlt, borderWidth: 2, borderColor: LMX.brandSoft }} contentFit="cover" transition={150} />
                : <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: LMX.brandSoft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 18, fontFamily: sans(700), color: LMX.brand }}>{initials}</Text></View>}
              <View style={{ position: 'absolute', right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, backgroundColor: LMX.brand, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="bike" size={11} color="#fff" strokeWidth={2} />
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('Votre livreur')}</Text>
              <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: sans(700), color: LMX.ink }}>{drvName || t('Votre livreur')}</Text>
              <Text numberOfLines={1} style={{ fontSize: 11.5, color: LMX.ink70, marginTop: 1 }}>
                {[drvVehicle, enRoute ? (eta?.duration ? t('Arrive dans ~{d}', { d: eta.duration }) : t('En route vers vous')) : arrived ? t('Arrivé à destination') : status === 'assigned-driver' ? t('Va récupérer votre commande') : ''].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {!!drvWa && (
              <Pressable onPress={() => Linking.openURL(waLink(drvWa))} accessibilityLabel="WhatsApp" style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}><Icon name="msg" size={18} color="#fff" /></Pressable>
            )}
            {!!drvPhone && (
              <Pressable onPress={() => Linking.openURL(`tel:${drvPhone}`)} accessibilityLabel={t('Appeler')} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: LMX.brand, alignItems: 'center', justifyContent: 'center' }}><Icon name="phone" size={18} color="#fff" /></Pressable>
            )}
          </View>
        </View>
      )}

      {/* Map + live status banner */}
      <View style={{ paddingHorizontal: 16 }}>
        <View style={{ position: 'relative' }}>
          {liveTracking ? (
            <LiveMap
              mapsKey={track!.maps_key}
              driver={{ lat: track!.driver!.lat as number, lng: track!.driver!.lng as number }}
              driverHeading={track!.driver!.heading ?? null}
              glideMs={3800}
              destination={track!.destination}
              destinationKind="customer"
              destinationLabel={t('Vous')}
              extra={track!.store && track!.store.lat != null && track!.store.lng != null ? { lat: track!.store.lat, lng: track!.store.lng, label: track!.store.name, kind: 'store' } : null}
              driverLabel={drvName || t('Livreur')}
              height={320}
              recenterKey={recenter}
              onEta={setEta}
              onTouchActive={setOnMap}
            />
          ) : (
            <View style={{ height: 220, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 12 }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: LMX.surface, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={delivered ? 'checkCircle' : failed ? 'close' : 'pin'} size={24} color={delivered ? LMX.emerald : failed ? LMX.rose : LMX.brand} />
              </View>
              <Text style={{ fontSize: 12.5, color: LMX.ink70, textAlign: 'center', lineHeight: 18 }}>
                {delivered ? t('Commande livrée.')
                  : failed ? t("Cette commande n'est plus active.")
                  : !live ? (hasDriver ? (drvName ? t("Votre livreur {name} s'occupe de votre commande.", { name: drvName }) : t("Votre livreur s'occupe de votre commande.")) : t('Suivez ici chaque étape de votre commande.'))
                  : (track?.active && hasDriver) ? t('En attente de la position du livreur en direct…')
                  : status === 'assigned-driver' ? t("Livreur assigné — la carte en direct s'activera dès qu'il sera en route.")
                  : t("Le suivi en direct s'affichera dès que votre commande sera en cours de livraison.")}
              </Text>
            </View>
          )}
          {liveTracking ? (
            <>
              <View style={{ position: 'absolute', top: 10, left: 10 }} pointerEvents="none">
                <MapLegend boxed items={[
                  ...(track!.store && track!.store.lat != null ? [{ color: PIN_COLOR.store, label: t('Magasin : point de départ'), kind: 'store' as const }] : []),
                  { color: PIN_COLOR.driver, label: t('Livreur : en livraison'), kind: 'driver' as const },
                  { color: PIN_COLOR.customer, label: t('Client : destination'), kind: 'customer' as const },
                ]} />
              </View>
              <Pressable onPress={() => setRecenter(k => k + 1)} accessibilityRole="button"
                style={{ position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.97)', paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: LMX.border }}>
                <Icon name="location" size={13} color={LMX.brand} />
                <Text style={{ fontSize: 11.5, fontFamily: sans(700), color: LMX.ink }}>{t('Recentrer')}</Text>
              </Pressable>
            </>
          ) : null}
          {!liveTracking && (
            <View style={{ position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row' }} pointerEvents="none">
              <View style={{ backgroundColor: 'rgba(255,255,255,0.95)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: failed ? LMX.rose : delivered ? LMX.emerald : LMX.amber }} />
                <Text style={{ fontSize: 11.5, fontFamily: sans(600) }}>{tServer(order.status_label)}</Text>
              </View>
            </View>
          )}
        </View>
        {liveTracking && (
          <View style={{ marginTop: 10, backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 14, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: LMX.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="package" size={19} color={LMX.brand} />
              </View>
              <Text style={{ flex: 1, fontSize: 15.5, fontFamily: sans(700), color: LMX.ink }}>{arrived ? t('Votre livreur est arrivé') : tServer(order.status_label) || t('Livraison en cours')}</Text>
              <View style={{ backgroundColor: LMX.brand, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
                <Text style={{ fontSize: 10, fontFamily: sans(700), color: '#fff' }}>{t('EN DIRECT')}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: LMX.surfaceAlt, borderRadius: 10, padding: 10 }}>
                <Icon name="pin" size={18} color={LMX.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('Distance restante')}</Text>
                  <Text style={{ fontSize: 15, fontFamily: sans(800), color: LMX.ink }}>{eta?.distance || '—'}</Text>
                </View>
              </View>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: LMX.surfaceAlt, borderRadius: 10, padding: 10 }}>
                <Icon name="truck" size={18} color={LMX.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('Arrivée estimée')}</Text>
                  <Text style={{ fontSize: 15, fontFamily: sans(800), color: LMX.ink }}>{arrived ? t('Arrivé') : (eta?.duration || '—')}</Text>
                </View>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* OTP / status card */}
      {!failed && (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          {delivered ? (
            <View style={{ backgroundColor: LMX.emeraldSoft, borderRadius: LMX.r.lg, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Icon name="checkCircle" size={22} color={LMX.emerald} />
              <Text style={{ flex: 1, fontSize: 13, fontFamily: sans(600), color: LMX.emerald }}>{t('Livraison confirmée. Merci pour votre commande !')}</Text>
            </View>
          ) : (
            <View style={{ backgroundColor: LMX.ink, borderRadius: LMX.r.lg, padding: 16, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Icon name="shield" size={22} color="#fff" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: '#fff', opacity: 0.65, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Code de confirmation')}</Text>
                  <Text style={{ fontSize: 12.5, color: '#fff', marginTop: 4, lineHeight: 17 }}>
                    {track?.otp
                      ? t('Communiquez ce code au livreur après avoir inspecté votre commande.')
                      : !live
                        ? t('Quand un livreur est assigné, vous recevez un code de confirmation par SMS/email. Communiquez-le au livreur après inspection.')
                      : arrived
                        ? t("Votre code de confirmation s'affichera ici. Communiquez-le au livreur après inspection.")
                        : t("Un code unique s'affichera ici à l'arrivée du livreur.")}
                  </Text>
                </View>
              </View>
              {!!track?.otp && (
                <View style={{ backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, paddingVertical: 14, alignItems: 'center' }}>
                  <Text style={{ fontSize: 30, letterSpacing: 8, fontFamily: mono(700), color: '#fff' }}>{track.otp}</Text>
                </View>
              )}
              {live && (!!track?.otp || ['out-delivery', 'driver-arrived', 'otp-pending'].includes(status)) && (
                <Pressable onPress={requestNewCode} disabled={newCodeBusy} accessibilityRole="button"
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', opacity: newCodeBusy ? 0.6 : 1 }}>
                  {newCodeBusy ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="refresh" size={15} color="#fff" />}
                  <Text style={{ fontSize: 13, fontFamily: sans(700), color: '#fff' }}>{t('Demander un nouveau code')}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      )}

      {failed && (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          <View style={{ backgroundColor: '#FFF5F5', borderRadius: LMX.r.lg, padding: 16, borderWidth: 1, borderColor: LMX.rose + '44', flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name="close" size={20} color={LMX.rose} />
            <Text style={{ flex: 1, fontSize: 13, fontFamily: sans(600), color: LMX.rose }}>{tServer(order.status_label)}</Text>
          </View>
        </View>
      )}

      {/* Order summary + timeline */}
      <View style={{ paddingHorizontal: 16, paddingTop: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }}>
          <Text style={{ fontSize: 13, fontFamily: sans(600) }}>{t('Commande {n}', { n: order.number })}</Text>
          {order.total != null && <Text style={{ color: LMX.ink50, fontFamily: mono(400), fontSize: 12 }}>{fr(order.total)} GNF</Text>}
        </View>
        {!failed && (steps.length > 0 ? <StepsTimeline steps={steps} /> : <Timeline status={status} />)}
      </View>

      {/* Items */}
      {items.length > 0 && (
        <View style={{ paddingHorizontal: 16, paddingTop: 18 }}>
          <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600), marginBottom: 8 }}>{t('Articles · {n}', { n: items.length })}</Text>
          <View style={{ borderRadius: LMX.r.lg, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border, overflow: 'hidden' }}>
            {items.map((it, i) => (
              <View key={`${it.id ?? i}-${i}`} style={{ flexDirection: 'row', gap: 12, padding: 12, alignItems: 'center', borderBottomWidth: i < items.length - 1 ? 1 : 0, borderBottomColor: LMX.hairline }}>
                {it.image
                  ? <ExpoImage source={{ uri: it.image }} style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: LMX.surfaceAlt }} />
                  : <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name="bag" size={18} color={LMX.ink30} /></View>}
                <Text numberOfLines={2} style={{ flex: 1, fontSize: 12.5, fontFamily: sans(500), color: LMX.ink }}>{it.name}</Text>
                <Text style={{ fontFamily: mono(600), fontSize: 12, color: LMX.ink70 }}>×{it.qty}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {!live && (
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: LMX.brandSoft, borderRadius: 12, padding: 12 }}>
            <Icon name="user" size={16} color={LMX.brand} />
            <Text style={{ flex: 1, fontSize: 12, color: LMX.brandDeep, lineHeight: 17 }}>
              {t('Connectez-vous avec le compte de la commande pour voir le livreur en direct sur la carte.')}
            </Text>
          </View>
        </View>
      )}
    </Screen>
  );
}

function RecentTrack({ id, date, status, emerald, last, onPress }: { id: string; date: string; status: string; emerald?: boolean; last?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: LMX.hairline }}>
      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name="package" size={15} color={LMX.ink} /></View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, fontFamily: mono(600) }}>{id}</Text>
        <Text style={{ fontSize: 11, color: LMX.ink50, marginTop: 2 }}>{date}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {emerald && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: LMX.emerald }} />}
        <Text style={{ fontSize: 11, fontFamily: sans(600), color: emerald ? LMX.emerald : LMX.ink70 }}>{status}</Text>
      </View>
      <Icon name="chevR" size={14} color={LMX.ink50} />
    </Pressable>
  );
}

export function ScreenTrackEntry() {
  const nav = useNavigation<any>();
  const route = useRoute<any>();
  const [number, setNumber]   = useState(route.params?.number ?? '');
  const [contact, setContact] = useState('');
  const [loading, setLoad]    = useState(false);
  const [error, setError]     = useState<unknown>(null);

  const track = async () => {
    const num = number.trim().replace(/^#/, '');
    if (!num) { Alert.alert(t('Numéro requis'), t('Veuillez entrer votre numéro de commande.')); return; }
    setLoad(true);
    setError(null);
    try {
      const c = contact.trim();
      const order = await ordersApi.track(num, c || undefined);
      nav.navigate('Tracking', { order, contact: c });
    } catch (e) {
      setError(e);
    } finally { setLoad(false); }
  };

  const notFound = isApiError(error) && error.kind === 'notfound';

  return (
    <Screen>
      <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Suivre une commande')} right={<IconBtn icon="headset" onPress={() => nav.navigate('Help')} />} />
      <View style={{ paddingHorizontal: 24, alignItems: 'center', paddingTop: 12 }}>
        <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: LMX.border, marginTop: 20 }}>
          <Icon name="package" size={36} color={LMX.ink} strokeWidth={1.5} />
        </View>
        <Text style={{ fontFamily: FONT.display, fontSize: 28, marginTop: 20, color: LMX.ink }}>{t('Où est ma commande ?')}</Text>
        <Text style={{ marginTop: 12, fontSize: 13, color: LMX.ink70, lineHeight: 20, textAlign: 'center', maxWidth: 280 }}>{t('Entrez votre numéro de commande — aucun compte requis.')}</Text>
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 24, gap: 14 }}>
        <Field label={t('Numéro de commande')} value={number} onChangeText={v => { setNumber(v); setError(null); }} prefix="#" placeholder="204-882" autoCapitalize="none" />
        <Field label={t('Email ou téléphone (facultatif)')} value={contact} onChangeText={setContact} keyboardType="email-address" autoCapitalize="none" placeholder={t('Pour voir le détail complet')} />
      </View>

      {!!error && !loading && (
        <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
          {notFound ? (
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: '#FFF5F5', borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.rose + '44', padding: 14 }}>
              <Icon name="search" size={18} color={LMX.rose} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13.5, fontFamily: sans(700), color: LMX.ink }}>{t('Commande introuvable')}</Text>
                <Text style={{ fontSize: 12.5, color: LMX.ink70, marginTop: 3, lineHeight: 18 }}>{t('Vérifiez le numéro de commande.')}</Text>
              </View>
            </View>
          ) : (
            <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border }}>
              <ErrorState title={t('Problème de connexion')} message={friendlyError(error)} onRetry={track} style={{ paddingVertical: 20 }} />
            </View>
          )}
        </View>
      )}

      <View style={{ paddingHorizontal: 20, paddingTop: 20 }}>
        {loading
          ? <ActivityIndicator color={LMX.brand} size="large" />
          : <Button full variant="accent" size="lg" icon="arrowR" onPress={track}>{t('Suivre la commande')}</Button>
        }
      </View>
    </Screen>
  );
}

function OrderCard({ order, onPress }: { order: any; onPress?: () => void }) {
  const statusColor = { active: LMX.emerald, prep: LMX.amber, done: LMX.ink70, refund: LMX.rose }[order.variant as string];
  return (
    <Pressable onPress={onPress} style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <View>
          <Text style={{ fontFamily: mono(600), fontSize: 12 }}>{order.id}</Text>
          <Text style={{ fontSize: 10.5, color: LMX.ink50, marginTop: 2 }}>{order.date}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: order.variant === 'active' ? LMX.emeraldSoft : LMX.surfaceAlt }}>
          {order.variant === 'active' && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: statusColor }} />}
          <Text style={{ color: statusColor, fontSize: 10.5, fontFamily: sans(700), textTransform: 'uppercase' }}>{order.status}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flexDirection: 'row' }}>
          {order.items.slice(0, 3).map((p: any, i: number) => (
            <ExpoImage key={p.id ?? i} source={{ uri: p.image || IMG(p.slug) }} style={{ width: 38, height: 38, borderRadius: 10, marginLeft: i > 0 ? -10 : 0, borderWidth: 2, borderColor: LMX.surface }} />
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 12.5, fontFamily: sans(500) }}>{order.items[0].name}{order.count > 1 ? t(' + {n} autres', { n: order.count - 1 }) : ''}</Text>
          <Text style={{ fontFamily: mono(400), fontSize: 12, color: LMX.ink70, marginTop: 4 }}>{fr(order.total)} <Text style={{ fontSize: 10, color: LMX.ink50 }}>GNF</Text></Text>
        </View>
      </View>
      <View style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: LMX.hairline, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 11.5, color: LMX.ink50 }}>{order.count > 1 ? t('{n} articles', { n: order.count }) : t('{n} article', { n: order.count })}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={{ fontSize: 12, color: LMX.brand, fontFamily: sans(600) }}>{t('Voir les détails')}</Text>
          <Icon name="chevR" size={13} color={LMX.brand} />
        </View>
      </View>
    </Pressable>
  );
}

function statusVariant(status: string) {
  if (['out-delivery', 'assigned-driver', 'driver-arrived', 'otp-pending'].includes(status)) return 'active';
  if (['processing', 'ready-dispatch', 'on-hold'].includes(status)) return 'prep';
  if (['completed', 'otp-verified'].includes(status)) return 'done';
  if (['cancelled', 'refunded', 'delivery-failed'].includes(status)) return 'refund';
  return 'prep';
}

export function ScreenOrdersList() {
  const nav = useNavigation<any>();
  const { isLoggedIn } = useAuth();
  const [filter, setFilter] = useState('all');
  const { data, isLoading: loading } = useQuery({
    queryKey: ['orders'],
    queryFn: () => ordersApi.list({ per_page: 20 }),
    enabled: isLoggedIn,
  });
  const orders = data?.orders ?? [];

  const filters = ['all', 'pending', 'processing', 'out-delivery', 'completed', 'cancelled'];

  // Map API order to local OrderCard shape
  const toCard = (o: Order) => ({
    id: o.number,
    date: o.date ? new Date(o.date.replace(' ', 'T')).toLocaleDateString(locale()) : '',
    total: o.total,
    items: o.items.map(i => ({ slug: '', image: i.image, name: i.name })),
    count: o.item_count,
    status: tServer(o.status_label),
    variant: statusVariant(o.status),
    orderId: o.id,
  });

  return (
    <Screen>
      <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Mes commandes')} right={<IconBtn icon="search" />} />

      {!isLoggedIn ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 }}>
          <Icon name="package" size={48} color={LMX.ink30} />
          <Text style={{ fontSize: 18, fontFamily: sans(600), color: LMX.ink, textAlign: 'center' }}>{t('Suivre vos commandes')}</Text>
          <Text style={{ fontSize: 13, color: LMX.ink70, textAlign: 'center', lineHeight: 19 }}>
            {t("Suivez une commande passée en tant qu'invité avec votre numéro de commande, ou connectez-vous pour retrouver tout votre historique.")}
          </Text>
          <Button variant="accent" onPress={() => nav.navigate('TrackEntry')}>{t('Suivre une commande')}</Button>
          <Pressable onPress={() => nav.navigate('SignIn')}>
            <Text style={{ fontSize: 13.5, color: LMX.brand, fontFamily: sans(600) }}>{t('Se connecter')}</Text>
          </Pressable>
        </View>
      ) : loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={LMX.brand} size="large" />
        </View>
      ) : orders.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 16 }}>
          <Icon name="package" size={48} color={LMX.ink30} />
          <Text style={{ fontSize: 18, fontFamily: sans(600), color: LMX.ink, textAlign: 'center' }}>{t("Aucune commande pour l'instant")}</Text>
          <Button variant="accent" onPress={() => nav.navigate('Main')}>{t('Commencer vos achats')}</Button>
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 14, flexWrap: 'wrap' }}>
            <Chip active={filter === 'all'} onPress={() => setFilter('all')}>{t('Tout · {n}', { n: orders.length })}</Chip>
            <Chip active={filter === 'processing'} onPress={() => setFilter('processing')}>{t('En prépa.')}</Chip>
            <Chip active={filter === 'out-delivery'} onPress={() => setFilter('out-delivery')}>{t('En route')}</Chip>
            <Chip active={filter === 'completed'} onPress={() => setFilter('completed')}>{t('Livré')}</Chip>
          </View>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            {orders
              .filter(o => filter === 'all' || o.status === filter)
              .map(o => <OrderCard key={o.id} order={toCard(o)} onPress={() => nav.navigate('OrderDetails', { orderId: o.id })} />)
            }
          </View>
        </>
      )}
    </Screen>
  );
}

function QuickActionTile({ icon, label, accent, onPress }: { icon: any; label: string; accent?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, paddingVertical: 14, borderRadius: LMX.r.lg, backgroundColor: accent ? LMX.ink : LMX.surface, borderWidth: accent ? 0 : 1, borderColor: LMX.border, alignItems: 'center', gap: 6 }}>
      <Icon name={icon} size={18} color={accent ? '#fff' : LMX.ink} />
      <Text style={{ fontSize: 11.5, fontFamily: sans(600), color: accent ? '#fff' : LMX.ink }}>{label}</Text>
    </Pressable>
  );
}

export function ScreenOrderDetails() {
  const nav   = useNavigation<any>();
  const route = useRoute<any>();
  const orderId: number | undefined = route.params?.orderId;

  const [cancelling, setC]  = useState(false);
  const [feeBusy, setFeeBusy] = useState<'accept' | 'decline' | null>(null);
  const [addrOpen, setAddrOpen] = useState(false);
  const { data: order = null, isLoading: loading, refetch } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => ordersApi.get(orderId as number),
    enabled: !!orderId,
  });

  const afterChange = async () => {
    await refetch();
    queryClient.invalidateQueries({ queryKey: ['orders'] });
  };

  const acceptFee = async () => {
    if (!order) return;
    setFeeBusy('accept');
    try {
      await ordersApi.acceptFee(order.id);
      await afterChange();
    } catch (e) {
      Alert.alert(t('Erreur'), friendlyError(e, t("Impossible d'accepter les frais.")));
    } finally { setFeeBusy(null); }
  };

  const declineFee = () => {
    if (!order) return;
    Alert.alert(
      t('Refuser les nouveaux frais ?'),
      t('Refuser les nouveaux frais de livraison annulera votre commande.'),
      [
        { text: t('Retour'), style: 'cancel' },
        { text: t('Refuser et annuler'), style: 'destructive', onPress: async () => {
          setFeeBusy('decline');
          try {
            await ordersApi.declineFee(order.id);
            await afterChange();
          } catch (e) {
            Alert.alert(t('Erreur'), friendlyError(e, t('Impossible de refuser les frais.')));
          } finally { setFeeBusy(null); }
        } },
      ],
    );
  };

  const handleCancel = () => {
    if (!order) return;
    Alert.alert(t('Annuler la commande'), t('Êtes-vous sûr de vouloir annuler ?'), [
      { text: t('Non'), style: 'cancel' },
      { text: t('Oui, annuler'), style: 'destructive', onPress: async () => {
        setC(true);
        try {
          await ordersApi.cancel(order.id, 'Annulation client via app');
          await refetch();
          queryClient.invalidateQueries({ queryKey: ['orders'] });
        } catch (e: any) {
          Alert.alert(t('Erreur'), friendlyError(e, t('Annulation impossible à ce stade.')));
        } finally { setC(false); }
      }}
    ]);
  };

  const canCancel = order && ['pending','processing','on-hold'].includes(order.status);
  const isActive  = order && ['out-delivery','assigned-driver','driver-arrived'].includes(order.status);

  const statusColor = (s: string) => {
    if (['completed','otp-verified'].includes(s)) return LMX.emerald;
    if (['out-delivery','assigned-driver'].includes(s)) return LMX.brand;
    if (['cancelled','delivery-failed'].includes(s)) return LMX.rose;
    return LMX.amber;
  };

  if (loading) return (
    <Screen>
      <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={LMX.brand} size="large" /></View>
    </Screen>
  );

  if (!order) return (
    <Screen>
      <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} title={t('Commande')} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <Icon name="package" size={48} color={LMX.ink30} />
        <Text style={{ fontSize: 15, color: LMX.ink70 }}>{t('Commande introuvable')}</Text>
      </View>
    </Screen>
  );

  return (
    <Screen footer={
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {canCancel && (
          <Button variant="ghost" size="md" style={{ flex: 1 }} onPress={handleCancel} disabled={cancelling}>
            {cancelling ? t('Annulation...') : t('Annuler')}
          </Button>
        )}
        {isActive && (
          <Button variant="primary" size="md" style={{ flex: 1 }} icon="truck" onPress={() => nav.navigate('Tracking', { orderId: order.id })}>{t('Suivre')}</Button>
        )}
        {!canCancel && !isActive && (
          <Button full variant="ghost" size="md" onPress={() => nav.navigate('Help')}>{t("Besoin d'aide ?")}</Button>
        )}
      </View>
    }>
      <AppBar left={<IconBtn icon="chevL" onPress={() => nav.goBack()} />} right={<IconBtn icon="share" />} />

      {/* Header */}
      <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
        <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Commande')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <Text style={{ fontFamily: mono(600), fontSize: 20 }}>{order.number}</Text>
          <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: statusColor(order.status) + '22' }}>
            <Text style={{ color: statusColor(order.status), fontSize: 11, fontFamily: sans(700), textTransform: 'uppercase' }}>{tServer(order.status_label)}</Text>
          </View>
        </View>
        {order.date && (
          <Text style={{ fontSize: 12, color: LMX.ink50, marginTop: 6 }}>
            {new Date(String(order.date).replace(' ', 'T')).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </Text>
        )}
      </View>

      {/* Quick actions */}
      <View style={{ paddingHorizontal: 16, paddingBottom: 16, flexDirection: 'row', gap: 8 }}>
        <QuickActionTile icon="truck" label={t('Suivre')} accent onPress={() => nav.navigate('Tracking', { orderId: order.id })} />
        <QuickActionTile icon="headset" label={t('Contact')} onPress={() => nav.navigate('Help')} />
      </View>

      {/* Items */}
      <Text style={{ paddingHorizontal: 16, fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>
        {t('Articles · {n}', { n: order.item_count })}
      </Text>
      <View style={{ margin: 16, marginTop: 8, borderRadius: LMX.r.lg, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border, overflow: 'hidden' }}>
        {order.items.map((it, i) => (
          <View key={it.id} style={{ flexDirection: 'row', gap: 12, padding: 12, alignItems: 'center', borderBottomWidth: i < order.items.length - 1 ? 1 : 0, borderBottomColor: LMX.hairline }}>
            {it.image
              ? <ExpoImage source={{ uri: it.image }} style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: LMX.surfaceAlt }} />
              : <View style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name="bag" size={20} color={LMX.ink30} /></View>
            }
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 12.5, fontFamily: sans(500) }}>{it.name}</Text>
              <Text style={{ fontFamily: mono(600), fontSize: 12, marginTop: 4 }}>
                ×{it.qty} · {fr(it.total)} <Text style={{ fontSize: 9, color: LMX.ink50 }}>GNF</Text>
              </Text>
            </View>
          </View>
        ))}
      </View>

      {/* Delivery & payment */}
      <Text style={{ paddingHorizontal: 16, fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Livraison & paiement')}</Text>
      <View style={{ margin: 16, marginTop: 8, borderRadius: LMX.r.lg, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border, overflow: 'hidden' }}>
        <SettingRow icon="pin" label={`${order.billing.city || 'Conakry'}`} sub={`${order.billing.first_name} ${order.billing.last_name} · ${order.billing.phone || ''}`} />
        <SettingRow icon="money" label={order.payment_method} sub={`${fr(order.total)} GNF`} last />
      </View>

      {/* Driver info */}
      {order.driver && (
        <>
          <Text style={{ paddingHorizontal: 16, fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Livreur')}</Text>
          <View style={{ margin: 16, marginTop: 8, borderRadius: LMX.r.lg, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border, overflow: 'hidden' }}>
            <SettingRow icon="bike" label={order.driver.name} sub={order.driver.phone} last />
          </View>
        </>
      )}

      {/* Delivery fee (server breakdown + customer-service review state) */}
      {(!!order.delivery_quote || order.fee_status === 'pending_review' || order.fee_status === 'awaiting_customer') && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 10 }}>
          {order.fee_status === 'awaiting_customer' && (
            <View style={{ padding: 16, borderRadius: LMX.r.lg, backgroundColor: '#FFF6E8', borderWidth: 1.5, borderColor: LMX.amber }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="money" size={18} color={LMX.amber} />
                <Text style={{ flex: 1, fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>
                  {t('Nouveaux frais de livraison : {amount} GNF', { amount: fr(order.delivery_quote?.total ?? order.shipping_total) })}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: LMX.ink70, marginTop: 6, lineHeight: 17 }}>
                {t('Le service client a ajusté les frais de livraison. Acceptez-les pour poursuivre la commande.')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <Button variant="ghost" size="md" style={{ flex: 1 }} onPress={declineFee} disabled={!!feeBusy}>
                  {feeBusy === 'decline' ? t('Annulation...') : t('Refuser')}
                </Button>
                <Button variant="accent" size="md" style={{ flex: 1 }} onPress={acceptFee} disabled={!!feeBusy}>
                  {feeBusy === 'accept' ? '...' : t('Accepter')}
                </Button>
              </View>
            </View>
          )}
          {order.fee_status === 'pending_review' && (
            <Notice tone="brand" text={t('Frais de livraison en cours de vérification par le service client')} />
          )}
          {!!order.delivery_quote && (
            <FeeBreakdown quote={order.delivery_quote} showReviewNotice={false} />
          )}
        </View>
      )}

      {order.can_change_address && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
          <Button full variant="soft" size="md" icon="pin" onPress={() => setAddrOpen(true)}>{t("Modifier l'adresse de livraison")}</Button>
        </View>
      )}
      {order.can_change_address && (
        <AddressChangeModal
          visible={addrOpen}
          order={order}
          onClose={() => setAddrOpen(false)}
          onApplied={async () => { setAddrOpen(false); await afterChange(); }}
        />
      )}

      {/* Summary */}
      <Text style={{ paddingHorizontal: 16, fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Récapitulatif')}</Text>
      <View style={{ margin: 16, marginTop: 8, padding: 16, borderRadius: LMX.r.lg, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border }}>
        <SummaryRow label={t('Sous-total ({n} articles)', { n: order.item_count })} value={order.total - order.shipping_total} />
        <SummaryRow label={t('Livraison')} value={order.shipping_total} />
        <View style={{ height: 1, backgroundColor: LMX.hairline, marginVertical: 10 }} />
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, fontFamily: sans(600) }}>{t('Total')}</Text>
          <Price value={order.total} size="md" />
        </View>
      </View>
    </Screen>
  );
}
