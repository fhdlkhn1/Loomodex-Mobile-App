import React, { useCallback, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, RefreshControl, TextInput, Alert } from 'react-native';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { Image as ExpoImage } from 'expo-image';
import { LMX, sans, gnf } from '../theme';
import { Icon, IconName } from '../Icon';
import { Screen } from '../components';
import { ErrorState } from '../components/StateViews';
import { useNotifications } from '../context/NotificationsContext';
import { repApi, RepOrderGroup, RepOrder } from '../api/rep';
import { Sheet } from '../components/StaffKit';
import { Button } from '../components';
import { friendlyError } from '../api/client';
import { t } from '../i18n';
import { RoleHeader, Centered, Chip, card, inputStyle } from './rep';

/**
 * Store representative home ("Espace représentant international"): greeting + store, overview
 * counters (published products, new requests, quotations pending, confirmed / in transit /
 * completed orders) and shortcuts. Counters come from GET /rep/overview.
 */

/** Emoji flag from a two-letter country code ("CN" → 🇨🇳). */
const flag = (code?: string) => (code && /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🌐');

function StatCard({ value, label, icon, color, onPress }: { value: number; label: string; icon: IconName; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, backgroundColor: LMX.surface, borderRadius: 14, borderWidth: 1, borderColor: LMX.border, padding: 12, minHeight: 82, justifyContent: 'space-between', opacity: pressed ? 0.85 : 1 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 24, fontFamily: sans(800), color: LMX.ink }}>{value}</Text>
        <Icon name={icon} size={20} color={color} />
      </View>
      <Text style={{ fontSize: 12, color: LMX.ink70, fontFamily: sans(500), marginTop: 6 }} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

function Shortcut({ label, icon, primary, onPress }: { label: string; icon: IconName; primary?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 12, borderRadius: 12,
      backgroundColor: primary ? LMX.accent : LMX.surface, borderWidth: primary ? 0 : 1, borderColor: LMX.border, opacity: pressed ? 0.85 : 1,
    }]}>
      <Icon name={icon} size={18} color={primary ? '#fff' : LMX.ink} />
      <Text style={{ flex: 1, fontSize: 12.5, fontFamily: sans(700), color: primary ? '#fff' : LMX.ink }} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

export function ScreenRepHome() {
  const nav = useNavigation<any>();
  const { unread } = useNotifications();
  const q = useQuery({ queryKey: ['rep-overview'], queryFn: repApi.overview });
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(useCallback(() => { q.refetch(); }, [])); // eslint-disable-line react-hooks/exhaustive-deps

  const onPull = async () => { setRefreshing(true); try { await q.refetch(); } finally { setRefreshing(false); } };
  const d = q.data;
  const store = d?.stores?.[0];
  const firstName = (d?.name || '').split(' ')[0];

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      {/* Header: logo + space name, bell */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <ExpoImage source={require('../../assets/logo.png')} style={{ width: 132, height: 30 }} contentFit="contain" contentPosition="left" />
          <Text style={{ fontSize: 11, color: LMX.ink50, fontFamily: sans(600), marginTop: 2 }}>{t('Espace représentant international')}</Text>
        </View>
        <Pressable onPress={() => nav.navigate('Notifications')} accessibilityLabel={t('Notifications')} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: LMX.surface, borderWidth: 1, borderColor: LMX.border, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="bell" size={20} color={LMX.ink} />
          {unread > 0 && (
            <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: LMX.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
              <Text style={{ color: '#fff', fontSize: 10, fontFamily: sans(700) }}>{unread > 99 ? '99+' : unread}</Text>
            </View>
          )}
        </Pressable>
      </View>

      {q.isLoading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
      : q.error ? <ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} />
      : d && (
        <View style={{ paddingHorizontal: 16, gap: 16, paddingBottom: 24 }}>
          {/* Greeting + store */}
          <View style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 }}>
            <Text style={{ flex: 1, fontSize: 14.5, fontFamily: sans(700), color: LMX.ink }} numberOfLines={1}>{t('Bonjour, {name}', { name: firstName || d.name })}</Text>
            {store && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, borderLeftWidth: 1, borderLeftColor: LMX.border, maxWidth: '58%' }}>
                <Text style={{ fontSize: 16 }}>{flag(store.code)}</Text>
                <Text style={{ fontSize: 12.5, fontFamily: sans(600), color: LMX.ink, flexShrink: 1 }} numberOfLines={1}>{store.name}</Text>
                <View style={{ backgroundColor: store.active ? LMX.emerald : LMX.ink30, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ color: '#fff', fontSize: 10.5, fontFamily: sans(700) }}>{store.active ? t('Actif') : t('Inactif')}</Text>
                </View>
              </View>
            )}
          </View>
          {d.stores.length > 1 && (
            <Text style={{ fontSize: 11.5, color: LMX.ink50, marginTop: -10 }}>{t('Vos boutiques : {list}', { list: d.stores.map(s => s.name).join(', ') })}</Text>
          )}
          {!store && <Text style={{ fontSize: 12.5, color: LMX.ink70 }}>{t("Aucune boutique ne vous est encore attribuée. Contactez l'administrateur Loomodex.")}</Text>}

          {/* Overview */}
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontFamily: sans(700), color: LMX.ink }}>{t("Vue d'ensemble")}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <StatCard value={d.counts.published} label={t('Produits publiés')} icon="package" color={LMX.brand} onPress={() => nav.navigate('Rep')} />
              <StatCard value={d.counts.new_requests} label={t('Nouvelles demandes')} icon="msg" color={LMX.accent} onPress={() => nav.navigate('RepRequests')} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <StatCard value={d.counts.quotes_pending} label={t('Devis en attente')} icon="receipt" color={LMX.accent} onPress={() => nav.navigate('RepRequests')} />
              <StatCard value={d.counts.orders_confirmed} label={t('Commandes confirmées')} icon="bag" color={LMX.emerald} onPress={() => nav.navigate('RepOrders', { group: 'confirmed' })} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <StatCard value={d.counts.orders_transit} label={t('Commandes en transit')} icon="truck" color={LMX.brand} onPress={() => nav.navigate('RepOrders', { group: 'transit' })} />
              <StatCard value={d.counts.orders_done} label={t('Commandes terminées')} icon="checkCircle" color={LMX.emerald} onPress={() => nav.navigate('RepOrders', { group: 'done' })} />
            </View>
          </View>

          {/* Shortcuts */}
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontFamily: sans(700), color: LMX.ink }}>{t('Raccourcis')}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Shortcut primary icon="plus" label={t('Ajouter un produit')} onPress={() => nav.navigate('RepProduct', { storeId: store?.id })} />
              <Shortcut icon="receipt" label={t('Gérer les devis')} onPress={() => nav.navigate('RepRequests')} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Shortcut icon="truck" label={t('Suivre les commandes')} onPress={() => nav.navigate('RepOrders')} />
              <Shortcut icon="headset" label={t('Service client')} onPress={() => nav.navigate('Help')} />
            </View>
          </View>
        </View>
      )}
    </Screen>
  );
}

const GROUPS: { key: RepOrderGroup | 'all'; label: string }[] = [
  { key: 'all', label: 'Toutes' },
  { key: 'confirmed', label: 'Confirmées' },
  { key: 'transit', label: 'En transit' },
  { key: 'done', label: 'Terminées' },
];
const GROUP_COLOR: Record<RepOrderGroup, string> = { confirmed: LMX.emerald, transit: LMX.brand, done: LMX.ink50 };

/** Orders of the representative's stores (customer identity not shown). */
export function ScreenRepOrders() {
  const route = useRoute<any>();
  const [group, setGroup] = useState<RepOrderGroup | 'all'>(route.params?.group ?? 'all');
  const q = useQuery({ queryKey: ['rep-orders', group], queryFn: () => repApi.orders(group === 'all' ? undefined : group) });
  const [refreshing, setRefreshing] = useState(false);
  const onPull = async () => { setRefreshing(true); try { await q.refetch(); } finally { setRefreshing(false); } };
  const list = q.data?.orders ?? [];
  const [stepFor, setStepFor] = useState<RepOrder | null>(null);
  const [step, setStep] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const openStep = (o: RepOrder) => { setStep(''); setNote(''); setStepFor(o); };
  const saveStep = async () => {
    if (!stepFor) return;
    if (!step) { Alert.alert(t('Étape'), t("Choisissez l'étape.")); return; }
    setSaving(true);
    try {
      await repApi.setIntlStep(stepFor.id, step, note.trim());
      setStepFor(null);
      await q.refetch();
      Alert.alert(t('Étape enregistrée'), t('Le client et le service client ont été prévenus.'));
    } catch (e) { Alert.alert(t('Erreur'), friendlyError(e)); }
    finally { setSaving(false); }
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader kicker={t('Représentant boutique')} title={t('Suivi des commandes')} onRefresh={() => q.refetch()} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 10 }}>
        {GROUPS.map(g => <Chip key={g.key} label={t(g.label)} on={group === g.key} onPress={() => setGroup(g.key)} />)}
      </View>
      {q.isLoading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
      : q.error ? <ErrorState message={friendlyError(q.error)} onRetry={() => q.refetch()} />
      : !list.length ? <Centered><Icon name="package" size={32} color={LMX.ink30} /><Text style={{ color: LMX.ink50, fontSize: 13, textAlign: 'center' }}>{t('Aucune commande pour le moment.')}</Text></Centered>
      : (
        <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 24 }}>
          {list.map(o => (
            <View key={o.id} style={{ ...card, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{t('Commande #{n}', { n: o.number })}</Text>
                <View style={{ backgroundColor: GROUP_COLOR[o.group] ?? LMX.ink50, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                  <Text style={{ color: '#fff', fontSize: 10.5, fontFamily: sans(700) }}>{o.status_label}</Text>
                </View>
              </View>
              {o.items.slice(0, 3).map((it, i) => (
                <Text key={i} style={{ fontSize: 12.5, color: LMX.ink70 }} numberOfLines={1}>{it.qty} × {it.name}</Text>
              ))}
              {o.items.length > 3 && <Text style={{ fontSize: 11.5, color: LMX.ink50 }}>{t('+ {n} autres articles', { n: o.items.length - 3 })}</Text>}
              {o.intl && (
                <View style={{ backgroundColor: LMX.brandSoft, borderRadius: 10, padding: 10, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name="truck" size={15} color={LMX.brand} />
                    <Text style={{ flex: 1, fontSize: 12.5, fontFamily: sans(700), color: LMX.ink }}>{t('Expédition internationale')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    {o.intl.steps.map(s => <View key={s.key} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: s.done ? LMX.brand : LMX.border }} />)}
                  </View>
                  <Text style={{ fontSize: 12, color: LMX.ink70 }}>{o.intl.step_label}</Text>
                  {o.group !== 'done' && <Button size="sm" variant="ghost" icon="pencil" onPress={() => openStep(o)}>{t("Mettre à jour l'étape")}</Button>}
                </View>
              )}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 11.5, color: LMX.ink50 }}>{o.date ? new Date(o.date).toLocaleDateString() : ''}</Text>
                <Text style={{ fontSize: 13, fontFamily: sans(700), color: LMX.ink }}>{gnf(o.total)}</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      <Sheet visible={!!stepFor} title={t("Étape d'expédition")} subtitle={stepFor ? t('Commande #{n}', { n: stepFor.number }) : undefined} onClose={() => setStepFor(null)}
        footer={<Button variant="accent" full disabled={saving} onPress={saveStep}>{saving ? t('Enregistrement…') : t('Enregistrer')}</Button>}>
        <View style={{ gap: 8 }}>
          {(stepFor?.intl?.steps ?? []).map(s => (
            <Pressable key={s.key} onPress={() => setStep(s.key)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: step === s.key ? LMX.brand : LMX.border, backgroundColor: step === s.key ? LMX.brandSoft : LMX.surface }}>
              <Icon name={s.done ? 'checkCircle' : 'chevR'} size={16} color={s.done ? LMX.emerald : LMX.ink50} />
              <Text style={{ flex: 1, fontSize: 13, fontFamily: sans(s.current ? 700 : 500), color: LMX.ink }}>{s.label}</Text>
              {s.current && <Text style={{ fontSize: 10.5, color: LMX.brand, fontFamily: sans(700) }}>{t('Actuelle')}</Text>}
            </Pressable>
          ))}
          <TextInput value={note} onChangeText={setNote} placeholder={t('Note (facultatif, ex. numéro de suivi)')} placeholderTextColor={LMX.ink30} style={inputStyle} maxLength={500} />
        </View>
      </Sheet>
    </Screen>
  );
}
