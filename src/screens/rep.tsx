import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, Pressable, TextInput, Alert, ActivityIndicator, ScrollView, Image, Switch, RefreshControl, Linking } from 'react-native';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LMX, sans, mono, gnf } from '../theme';
import { Icon } from '../Icon';
import { Screen, IconBtn, Button } from '../components';
import { Sheet, Pill } from '../components/StaffKit';
import { ErrorState } from '../components/StateViews';
import { friendlyError } from '../api/client';
import { repApi, RepProduct, RepProductStatus, RepCase, RepProposalLine } from '../api/rep';
import { StoreQuote } from '../api/products';
import { t } from '../i18n';
import { useCaseChat, chatTime } from '../hooks/useCaseChat';
import { ChatBubble } from './stores';
import { CASE_STATUS, QUOTE_STATUS, COSTS, TYPE_LABEL } from './csRequests';

/**
 * Store representative (role lmx_representative) — minimum version of the website page
 * /representative-dashboard/: quick on/off + price on the products of his stores, and the
 * customer requests of his stores (internal chat with Customer Service, proposals).
 * Full product editing (photos, description, variants…) stays on the website.
 */

const REP_WEB_URL = 'https://loomodex.com/representative-dashboard/';

const PRODUCT_STATUS: Record<RepProductStatus, { label: string; color: string }> = {
  published:   { label: 'Publié',       color: LMX.emerald },
  unavailable: { label: 'Indisponible', color: LMX.amber },
  draft:       { label: 'Brouillon',    color: LMX.ink50 },
};

const inputStyle = { backgroundColor: LMX.surface, borderRadius: 10, borderWidth: 1, borderColor: LMX.border, paddingHorizontal: 10, minHeight: 42, fontSize: 13.5, color: LMX.ink } as const;
const card = { backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 12 } as const;

/** "Customer AB12C" from the API → "Client AB12C" in French. */
const customerLabel = (s?: string) => (s ? s.replace(/^Customer\b/, t('Client')) : '');
const caseTitle = (c: RepCase) => c.product?.name || c.item_name || c.description || t(c.type === 'appointment' ? 'Rendez-vous' : 'Recherche de produit');
const caseOpen = (status: string) => status !== 'converted' && status !== 'closed';

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: on ? LMX.navy : LMX.surface, borderWidth: 1, borderColor: on ? LMX.navy : LMX.border }}>
      <Text style={{ fontSize: 12, fontFamily: sans(600), color: on ? '#fff' : LMX.ink70 }}>{label}</Text>
    </Pressable>
  );
}

/** Role header: kicker + title, back only when there is somewhere to go back to. */
function RoleHeader({ kicker, title, onRefresh }: { kicker: string; title: string; onRefresh?: () => void }) {
  const nav = useNavigation<any>();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
      {nav.canGoBack() && <IconBtn icon="chevL" onPress={() => nav.goBack()} />}
      <View style={{ flex: 1, paddingLeft: nav.canGoBack() ? 0 : 4 }}>
        <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{kicker}</Text>
        <Text style={{ fontSize: 17, fontFamily: sans(700), color: LMX.ink, marginTop: 1 }}>{title}</Text>
      </View>
      {onRefresh && <IconBtn icon="refresh" onPress={onRefresh} />}
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={{ paddingVertical: 40, alignItems: 'center', paddingHorizontal: 24, gap: 8 }}>{children}</View>;
}

// ── Mes produits ────────────────────────────────────────────────

export function ScreenRep() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['rep-me'], queryFn: repApi.me });
  const stores = useMemo(() => me.data?.stores ?? [], [me.data]);
  const [storeId, setStoreId] = useState(0); // 0 = all my stores
  const products = useQuery({ queryKey: ['rep-products', storeId], queryFn: () => repApi.products(storeId || undefined), enabled: stores.length > 0 });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [priceFor, setPriceFor] = useState<RepProduct | null>(null);
  const [price, setPrice] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const storeName = useMemo(() => Object.fromEntries(stores.map(s => [s.id, s.name])), [stores]);
  const list = products.data?.products ?? [];
  const published = list.filter(p => p.status === 'published').length;
  const unavailable = list.filter(p => p.status === 'unavailable').length;

  const refresh = async () => {
    setRefreshing(true);
    try { await Promise.all([me.refetch(), stores.length ? products.refetch() : Promise.resolve()]); }
    finally { setRefreshing(false); }
  };

  /** Replace one product in the cached list (optimistic update / server answer). */
  const patchCache = (id: number, patch: Partial<RepProduct>) => {
    qc.setQueryData<{ products: RepProduct[] }>(['rep-products', storeId], old =>
      old ? { products: old.products.map(p => (p.id === id ? { ...p, ...patch } : p)) } : old);
  };

  const toggle = async (p: RepProduct, on: boolean) => {
    const status: RepProductStatus = on ? 'published' : 'unavailable';
    const before = p.status;
    patchCache(p.id, { status });
    setBusyId(p.id);
    try {
      const r = await repApi.updateProduct(p.id, p.store_id, { status });
      if (r?.product) patchCache(p.id, r.product);
      qc.invalidateQueries({ queryKey: ['rep-products'] });
    } catch (e) {
      patchCache(p.id, { status: before });
      Alert.alert(t('Erreur'), friendlyError(e));
    } finally { setBusyId(null); }
  };

  const openPrice = (p: RepProduct) => { setPrice(Number(p.price) > 0 ? String(Math.round(Number(p.price))) : ''); setPriceFor(p); };
  const savePrice = async () => {
    const p = priceFor;
    if (!p) return;
    const v = price.replace(/\D/g, '');
    if (!v || Number(v) <= 0) { Alert.alert(t('Montant invalide'), t('Entrez un prix supérieur à zéro.')); return; }
    setBusyId(p.id);
    try {
      const r = await repApi.updateProduct(p.id, p.store_id, { price: v });
      patchCache(p.id, r?.product ?? { price: v });
      qc.invalidateQueries({ queryKey: ['rep-products'] });
      setPriceFor(null);
    } catch (e) { Alert.alert(t('Erreur'), friendlyError(e)); }
    finally { setBusyId(null); }
  };

  const loading = me.isLoading || (stores.length > 0 && products.isLoading);
  const error = me.error || products.error;

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader kicker={t('Représentant boutique')} title={t('Mes produits')} onRefresh={refresh} />

      {loading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
      : error && !(me.data && products.data) ? <ErrorState message={friendlyError(error)} onRetry={refresh} />
      : stores.length === 0 ? (
        <Centered>
          <Icon name="storefront" size={30} color={LMX.ink30} />
          <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{t('Aucune boutique assignée')}</Text>
          <Text style={{ fontSize: 12.5, color: LMX.ink50, textAlign: 'center' }}>{t("Demandez à l'administrateur de vous ajouter à une boutique.")}</Text>
        </Centered>
      ) : (
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          {stores.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Chip label={t('Toutes mes boutiques')} on={storeId === 0} onPress={() => setStoreId(0)} />
              {stores.map(s => <Chip key={s.id} label={s.name} on={storeId === s.id} onPress={() => setStoreId(s.id)} />)}
            </ScrollView>
          )}
          {stores.length === 1 && <Text style={{ fontSize: 12.5, color: LMX.ink70, fontFamily: sans(600) }}>{stores[0].name}</Text>}

          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: LMX.brandSoft, borderRadius: 12, padding: 10 }}>
            <Icon name="pencil" size={14} color={LMX.brand} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 12, color: LMX.ink70, lineHeight: 17 }}>
                {t('Modification complète sur le site web')} — {t('photos, description, variantes, nouveaux produits.')}
              </Text>
              <Pressable onPress={() => Linking.openURL(REP_WEB_URL).catch(() => {})} hitSlop={6}>
                <Text style={{ fontSize: 12, fontFamily: sans(700), color: LMX.brand }}>{t('Ouvrir le site web')} ›</Text>
              </Pressable>
            </View>
          </View>

          <Text style={{ fontSize: 12, color: LMX.ink50 }}>
            {t('{n} produit(s)', { n: list.length })} · {t('{n} publié(s)', { n: published })} · {t('{n} indisponible(s)', { n: unavailable })}
          </Text>

          {list.length === 0 && (
            <Centered>
              <Icon name="tag" size={28} color={LMX.ink30} />
              <Text style={{ fontSize: 13, color: LMX.ink50, textAlign: 'center' }}>{t('Aucun produit dans cette boutique. Ajoutez vos produits sur le site web.')}</Text>
            </Centered>
          )}

          {list.map(p => {
            const st = PRODUCT_STATUS[p.status] ?? PRODUCT_STATUS.draft;
            const img = p.images?.find(i => !!i.url)?.url || null;
            const busy = busyId === p.id;
            return (
              <View key={p.id} style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                {img
                  ? <Image source={{ uri: img }} style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: LMX.surfaceAlt }} />
                  : <View style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: LMX.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name="image" size={18} color={LMX.ink30} /></View>}
                <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
                  <Text numberOfLines={2} style={{ fontSize: 13.5, fontFamily: sans(600), color: LMX.ink }}>{p.name}</Text>
                  {stores.length > 1 && storeId === 0 && <Text numberOfLines={1} style={{ fontSize: 11, color: LMX.ink50 }}>{storeName[p.store_id] ?? ''}</Text>}
                  <Pressable onPress={() => openPrice(p)} disabled={busy} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
                    <Text style={{ fontSize: 13, fontFamily: mono(700), color: Number(p.price) > 0 ? LMX.ink : LMX.ink50 }}>
                      {Number(p.price) > 0 ? gnf(Number(p.price)) : t('Prix non défini')}
                    </Text>
                    <Icon name="pencil" size={12} color={LMX.brand} />
                  </Pressable>
                  <Pill label={t(st.label)} color={st.color} />
                </View>
                <View style={{ alignItems: 'center', gap: 2, width: 64 }}>
                  {p.status === 'draft' ? (
                    <Text style={{ fontSize: 10.5, color: LMX.ink50, textAlign: 'center' }}>{t('À publier sur le site web')}</Text>
                  ) : busy && !priceFor ? (
                    <ActivityIndicator color={LMX.brand} />
                  ) : (
                    <>
                      <Switch
                        value={p.status === 'published'}
                        onValueChange={v => toggle(p, v)}
                        disabled={busy}
                        trackColor={{ false: LMX.ink10, true: LMX.emerald }}
                        thumbColor="#fff"
                        accessibilityLabel={t('Publié')}
                      />
                      <Text style={{ fontSize: 9.5, color: LMX.ink50, fontFamily: sans(600), textAlign: 'center' }}>{p.status === 'published' ? t('En vente') : t('Indisponible')}</Text>
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}

      <Sheet visible={!!priceFor} title={t('Modifier le prix')} subtitle={priceFor?.name} onClose={() => setPriceFor(null)}
        footer={<Button variant="accent" full disabled={busyId !== null} onPress={savePrice}>{busyId !== null ? t('Enregistrement…') : t('Enregistrer')}</Button>}>
        <Text style={{ fontSize: 12, color: LMX.ink70, fontFamily: sans(500) }}>{t('Prix de vente (GNF)')}</Text>
        <TextInput value={price} onChangeText={v => setPrice(v.replace(/\D/g, ''))} keyboardType="number-pad" autoFocus
          placeholder="0" placeholderTextColor={LMX.ink30} style={{ ...inputStyle, fontSize: 18, fontFamily: mono(700), minHeight: 50 }} />
        {Number(price) > 0 && <Text style={{ fontSize: 12, color: LMX.ink50 }}>{gnf(Number(price))}</Text>}
      </Sheet>
    </Screen>
  );
}

// ── Demandes ────────────────────────────────────────────────────

export function ScreenRepRequests() {
  const nav = useNavigation<any>();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [refreshing, setRefreshing] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['rep-cases'], queryFn: repApi.cases });
  // Back from a request: statuses and unread counts may have changed.
  useFocusEffect(useCallback(() => { refetch(); }, [refetch]));

  const all = data?.cases ?? [];
  const open = all.filter(c => caseOpen(c.status));
  const shown = filter === 'open' ? open : all;
  const onPull = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader kicker={t('Représentant boutique')} title={t('Demandes')} onRefresh={() => refetch()} />
      <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 16 }}>
        <Chip label={`${t('En cours')} (${open.length})`} on={filter === 'open'} onPress={() => setFilter('open')} />
        <Chip label={`${t('Toutes')} (${all.length})`} on={filter === 'all'} onPress={() => setFilter('all')} />
      </View>
      {isLoading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
      : error && !data ? <ErrorState message={friendlyError(error)} onRetry={() => refetch()} />
      : (
        <View style={{ padding: 16, gap: 10 }}>
          {shown.length === 0 && (
            <Centered>
              <Icon name="msg" size={28} color={LMX.ink30} />
              <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{t('Aucune demande')}</Text>
              <Text style={{ fontSize: 12.5, color: LMX.ink50, textAlign: 'center' }}>{t('Les demandes des clients pour vos boutiques apparaîtront ici.')}</Text>
            </Centered>
          )}
          {shown.map(c => {
            const st = CASE_STATUS[c.status] ?? { label: c.status_label, color: LMX.ink50 };
            const unread = Number(c.unread) || 0;
            return (
              <Pressable key={c.id} onPress={() => nav.navigate('RepRequest', { caseId: c.id })}
                style={{ ...card, gap: 4, borderColor: unread ? LMX.brand + '66' : LMX.border }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 12.5, fontFamily: mono(700), color: LMX.brand }}>{c.ref}</Text>
                  <Pill label={t(st.label)} color={st.color} />
                </View>
                <Text numberOfLines={2} style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{caseTitle(c)}</Text>
                <Text style={{ fontSize: 12, color: LMX.ink70 }}>{c.store?.name} · {t(TYPE_LABEL[c.type] || c.type)} · {t('Qté {n}', { n: c.qty })}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <Text style={{ fontSize: 12, color: LMX.ink50 }}>{customerLabel(c.customer)} · {chatTime(c.created_at)}</Text>
                  {(!!c.order || !!c.order_id) && (
                    <Text style={{ fontSize: 11.5, fontFamily: sans(700), color: LMX.emerald }}>{t('Commande #{n}', { n: c.order?.number ?? c.order_id ?? '' })}</Text>
                  )}
                  {unread > 0 && (
                    <View style={{ backgroundColor: LMX.rose, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 }}>
                      <Text style={{ fontSize: 10.5, fontFamily: sans(700), color: '#fff' }}>{t('{n} nouveau(x)', { n: unread })}</Text>
                    </View>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

// ── Demande (détail) ────────────────────────────────────────────

type DraftLine = { product_id: number | null; name: string; qty: string; unit_cost: string; cost_currency: string };

export function ScreenRepRequest() {
  const qc = useQueryClient();
  const caseId: number = Number(useRoute<any>().params?.caseId) || 0;
  const { data: c, isLoading, error, refetch } = useQuery({ queryKey: ['rep-case', caseId], queryFn: () => repApi.get(caseId), enabled: !!caseId });
  const chat = useCaseChat(`rep:${caseId}`, after => repApi.messages(caseId, after), body => repApi.send(caseId, body), !!caseId);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Proposal composer
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [timing, setTiming] = useState('');
  const [notes, setNotes] = useState('');
  const [pickFor, setPickFor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const storeId = c?.store?.id ?? 0;
  const storeProducts = useQuery({ queryKey: ['rep-products', storeId], queryFn: () => repApi.products(storeId), enabled: open && !!storeId });

  const onPull = async () => { setRefreshing(true); try { await Promise.all([refetch(), chat.reload()]); } finally { setRefreshing(false); } };

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try { await chat.send(text.trim()); setText(''); }
    catch (e) { Alert.alert(t('Erreur'), friendlyError(e)); }
    finally { setSending(false); }
  };

  const openComposer = () => {
    if (!c) return;
    setLines([{ product_id: c.product?.id ?? null, name: c.product?.name || c.item_name || '', qty: String(c.qty || 1), unit_cost: '', cost_currency: '' }]);
    setTiming(''); setNotes(''); setPickFor(null); setOpen(true);
  };
  const setLine = (i: number, patch: Partial<DraftLine>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = async () => {
    const clean: RepProposalLine[] = lines
      .filter(l => l.product_id || l.name.trim())
      .map(l => ({ product_id: l.product_id, name: l.name.trim(), qty: Math.max(1, Number(l.qty) || 1), unit_cost: l.unit_cost.trim(), cost_currency: l.cost_currency.trim() }));
    if (!clean.length) { Alert.alert(t('Proposition'), t('Ajoutez au moins une ligne.')); return; }
    setBusy(true);
    try {
      await repApi.proposal(caseId, { lines: clean, timing: timing.trim(), notes: notes.trim() });
      setOpen(false);
      await refetch();
      qc.invalidateQueries({ queryKey: ['rep-cases'] });
      Alert.alert(t('Proposition envoyée'), t('Le service client prépare le devis du client à partir de votre proposition.'));
    } catch (e) { Alert.alert(t('Erreur'), friendlyError(e)); }
    finally { setBusy(false); }
  };

  if (!c) {
    return (
      <Screen>
        <RoleHeader kicker={t('Demande')} title={t('Demande')} />
        {error ? <ErrorState message={friendlyError(error)} onRetry={() => refetch()} />
          : isLoading || caseId ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
          : <Centered><Text style={{ color: LMX.ink50 }}>{t('Demande introuvable.')}</Text></Centered>}
      </Screen>
    );
  }

  const st = CASE_STATUS[c.status] ?? { label: c.status_label, color: LMX.ink50 };
  const editable = caseOpen(c.status);
  const proposals = (c.quotes ?? []).filter((q: StoreQuote) => q.kind === 'proposal');
  const productList = storeProducts.data?.products ?? [];

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader kicker={t('Demande')} title={c.ref} onRefresh={() => { refetch(); chat.reload(); }} />
      <View style={{ paddingHorizontal: 16, gap: 12, paddingBottom: 24 }}>
        {/* Request */}
        <View style={{ ...card, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 12, color: LMX.ink50 }}>{t(TYPE_LABEL[c.type] || c.type)} · {chatTime(c.created_at)}</Text>
            <Pill label={t(st.label)} color={st.color} />
          </View>
          <Text style={{ fontSize: 15, fontFamily: sans(700), color: LMX.ink }}>{caseTitle(c)}</Text>
          <Text style={{ fontSize: 12.5, color: LMX.ink70 }}>
            {c.store?.name} · {t('Qté {n}', { n: c.qty })}{c.variation ? ` · ${c.variation}` : ''}
          </Text>
          <Text style={{ fontSize: 12.5, color: LMX.ink70 }}>
            {customerLabel(c.customer)}
            {c.fulfillment ? ` · ${c.fulfillment === 'collection' ? t('Retrait') : t('Livraison')}${c.city ? ` · ${c.city}` : ''}` : ''}
          </Text>
          {!!c.description && c.description !== caseTitle(c) && <Text style={{ fontSize: 12.5, color: LMX.ink70 }}>{c.description}</Text>}
          {!!c.comment && <Text style={{ fontSize: 12.5, color: LMX.ink70 }}>“{c.comment}”</Text>}
          {!!c.photo && <Image source={{ uri: c.photo }} style={{ width: 90, height: 90, borderRadius: 8, marginTop: 4 }} />}
          {(!!c.order || !!c.order_id) && (
            <Text style={{ fontSize: 12.5, fontFamily: sans(700), color: LMX.emerald, marginTop: 2 }}>
              {t('Commande #{n}', { n: c.order?.number ?? c.order_id ?? '' })}{c.order?.status_label ? ` — ${t(c.order.status_label)}` : ''}
            </Text>
          )}
          <Text style={{ fontSize: 11, color: LMX.ink50, marginTop: 4 }}>{t("Vous ne voyez jamais l'identité du client : le service client lui répond.")}</Text>
        </View>

        {/* Proposals already sent (read-only) */}
        {proposals.length > 0 && <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Propositions envoyées')}</Text>}
        {proposals.map(p => (
          <View key={p.id} style={{ backgroundColor: '#F5F3FF', borderRadius: LMX.r.lg, padding: 12, gap: 3 }}>
            <Text style={{ fontSize: 13, fontFamily: sans(700), color: '#5B21B6' }}>{t('Proposition v{v}', { v: p.version })} · {t(QUOTE_STATUS[p.status] || p.status_label || p.status)}</Text>
            {p.lines.map((l: any, i: number) => (
              <Text key={i} style={{ fontSize: 12.5, color: LMX.ink70 }}>• {l.name} × {l.qty}{l.unit_cost ? ` · ${t('coût')} ${l.unit_cost} ${l.cost_currency || ''}` : ''}{l.availability ? ` · ${l.availability}` : ''}</Text>
            ))}
            {!!(p as any).costs && Object.keys(COSTS).filter(k => (p as any).costs[k]?.amount != null).map(k => {
              const x = (p as any).costs[k];
              return <Text key={k} style={{ fontSize: 11.5, color: LMX.ink50 }}>{t(COSTS[k])} : {x.amount} {x.currency || ''} ({t(x.status === 'confirmed' ? 'confirmé' : x.status === 'estimated' ? 'estimé' : 'inconnu')})</Text>;
            })}
            {!!p.timing && <Text style={{ fontSize: 12, color: LMX.ink70 }}>{t('Délai')} : {p.timing}</Text>}
            {!!p.notes && <Text style={{ fontSize: 12, color: LMX.ink70 }}>{p.notes}</Text>}
          </View>
        ))}

        {editable
          ? <Button full variant="accent" icon="plus" onPress={openComposer}>{t('Envoyer une proposition')}</Button>
          : <Text style={{ fontSize: 12, color: LMX.ink50 }}>{c.status === 'converted' ? t('Demande commandée — aucune nouvelle proposition nécessaire.') : t('Demande clôturée — aucune nouvelle proposition nécessaire.')}</Text>}

        {/* Internal conversation with Customer Service */}
        <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600), marginTop: 4 }}>{t('Conversation avec le service client')}</Text>
        {chat.messages.map(m => <ChatBubble key={m.id} m={m} />)}
        {chat.loading ? <ActivityIndicator color={LMX.brand} />
          : chat.messages.length === 0 && (
            chat.error
              ? <Pressable onPress={() => chat.reload()}><Text style={{ fontSize: 12, color: LMX.rose }}>{friendlyError(chat.error)} · <Text style={{ color: LMX.brand, fontFamily: sans(600) }}>{t('Réessayer')}</Text></Text></Pressable>
              : <Text style={{ fontSize: 12, color: LMX.ink50 }}>{t('Aucun message.')}</Text>
          )}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput value={text} onChangeText={setText} placeholder={t('Écrire au service client…')} placeholderTextColor={LMX.ink30} multiline style={{ flex: 1, ...inputStyle, paddingVertical: 10 }} />
          <Button disabled={sending || !text.trim()} onPress={send} icon="arrowR">{t('Envoyer')}</Button>
        </View>
      </View>

      {/* Proposal composer (product picker shown inside the same sheet) */}
      <Sheet visible={open} title={pickFor !== null ? t('Produits de la boutique') : t('Proposition pour le service client')}
        subtitle={pickFor !== null ? undefined : t('Lignes, coûts et délai — le service client prépare le devis du client à partir de votre proposition.')}
        onClose={() => (pickFor !== null ? setPickFor(null) : setOpen(false))}
        footer={pickFor !== null
          ? <Button variant="ghost" full onPress={() => setPickFor(null)}>{t('Retour')}</Button>
          : <Button variant="accent" full disabled={busy} onPress={submit}>{busy ? t('Envoi…') : t('Envoyer la proposition')}</Button>}>
        {pickFor !== null ? (
          <View style={{ gap: 6 }}>
            {storeProducts.isLoading ? <ActivityIndicator color={LMX.brand} />
            : storeProducts.error ? <Text style={{ fontSize: 12.5, color: LMX.rose }}>{friendlyError(storeProducts.error)}</Text>
            : productList.length === 0 ? <Text style={{ color: LMX.ink50 }}>{t('Aucun produit dans cette boutique.')}</Text>
            : productList.map(p => {
              const img = p.images?.find(i => !!i.url)?.url || null;
              return (
                <Pressable key={p.id} onPress={() => { setLine(pickFor, { product_id: p.id, name: p.name }); setPickFor(null); }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: LMX.border }}>
                  {img ? <Image source={{ uri: img }} style={{ width: 40, height: 40, borderRadius: 6 }} /> : <View style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: LMX.surfaceAlt }} />}
                  <Text numberOfLines={2} style={{ flex: 1, fontSize: 13, color: LMX.ink }}>{p.name}</Text>
                  <Text style={{ fontSize: 12, color: LMX.ink50 }}>{Number(p.price) > 0 ? gnf(Number(p.price)) : '—'}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {lines.map((l, i) => (
              <View key={i} style={{ borderWidth: 1, borderColor: LMX.border, borderRadius: 10, padding: 8, gap: 6 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable onPress={() => setPickFor(i)} style={{ ...inputStyle, flex: 1, justifyContent: 'center' }}>
                    <Text numberOfLines={1} style={{ fontSize: 13, color: l.product_id ? LMX.ink : LMX.ink50 }}>{l.product_id ? l.name : t('Choisir un produit (facultatif)')}</Text>
                  </Pressable>
                  {!!l.product_id && (
                    <Pressable onPress={() => setLine(i, { product_id: null })} style={{ justifyContent: 'center', paddingHorizontal: 6 }} hitSlop={6}>
                      <Icon name="close" size={14} color={LMX.ink50} />
                    </Pressable>
                  )}
                </View>
                {!l.product_id && <TextInput value={l.name} onChangeText={v => setLine(i, { name: v })} placeholder={t('Nom (texte libre)')} placeholderTextColor={LMX.ink30} style={inputStyle} />}
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TextInput value={l.qty} onChangeText={v => setLine(i, { qty: v.replace(/\D/g, '') })} keyboardType="number-pad" placeholder={t('Qté')} placeholderTextColor={LMX.ink30} style={{ width: 64, ...inputStyle }} />
                  <TextInput value={l.unit_cost} onChangeText={v => setLine(i, { unit_cost: v.replace(/[^\d.,]/g, '') })} keyboardType="decimal-pad" placeholder={t('Coût unitaire')} placeholderTextColor={LMX.ink30} style={{ flex: 1, ...inputStyle }} />
                  <TextInput value={l.cost_currency} onChangeText={v => setLine(i, { cost_currency: v.toUpperCase().slice(0, 4) })} autoCapitalize="characters" placeholder="USD" placeholderTextColor={LMX.ink30} style={{ width: 62, ...inputStyle }} />
                  {lines.length > 1 && (
                    <Pressable onPress={() => setLines(ls => ls.filter((_, j) => j !== i))} style={{ justifyContent: 'center', paddingHorizontal: 4 }}><Icon name="trash" size={16} color={LMX.rose} /></Pressable>
                  )}
                </View>
              </View>
            ))}
            <Button size="sm" variant="ghost" icon="plus" onPress={() => setLines(ls => [...ls, { product_id: null, name: '', qty: '1', unit_cost: '', cost_currency: '' }])}>{t('Ajouter une ligne')}</Button>
            <TextInput value={timing} onChangeText={setTiming} placeholder={t('Délai (ex. 15 jours)')} placeholderTextColor={LMX.ink30} style={inputStyle} />
            <TextInput value={notes} onChangeText={setNotes} placeholder={t('Questions, documents, notes')} placeholderTextColor={LMX.ink30} multiline style={{ ...inputStyle, minHeight: 70, paddingVertical: 10, textAlignVertical: 'top' }} />
            <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('Coûts détaillés (transport, inspection, emballage…) : sur le site web.')}</Text>
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
