import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, Pressable, TextInput, Alert, ActivityIndicator, ScrollView, RefreshControl, Linking } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LMX, sans, mono, gnf } from '../theme';
import { Icon } from '../Icon';
import { Screen, IconBtn, Button } from '../components';
import { Sheet, Pill, TextArea, todayYmd } from '../components/StaffKit';
import { ErrorState } from '../components/StateViews';
import { friendlyError } from '../api/client';
import { accountantApi, AccountantOverview, DepositDecision } from '../api/accountant';
import { LedgerEntry, LedgerStatus, PartyType, FinanceProfile } from '../api/finance';
import { t, tServer, tNote } from '../i18n';
import { chatTime } from '../hooks/useCaseChat';

/**
 * Accountant (role lmx_accountant) — minimum version of the website page /accountant-dashboard/:
 * overview KPIs for a period, deposits to verify (confirm / partly received / reject) and the
 * beneficiaries' balances. Payments, subscriptions, ledger search and reports stay on the website.
 */

const ACCOUNTANT_WEB_URL = 'https://loomodex.com/accountant-dashboard/';

const STATUS: Record<LedgerStatus, { label: string; color: string }> = {
  pending:               { label: 'En attente',                 color: LMX.ink50 },
  awaiting_verification: { label: 'En attente de vérification', color: LMX.accent },
  awaiting_confirmation: { label: 'À confirmer',                color: LMX.accent },
  confirmed:             { label: 'Confirmé',                   color: LMX.emerald },
  partially_confirmed:   { label: 'Partiellement confirmé',     color: LMX.brand },
  discrepancy_reported:  { label: 'Écart signalé',              color: LMX.rose },
  rejected:              { label: 'Refusé',                     color: LMX.rose },
  cancelled:             { label: 'Annulé',                     color: LMX.ink50 },
};

const PARTY: Record<string, string> = {
  seller: 'Vendeur', driver: 'Livreur', partner: 'Partenaire logistique', agent: 'Agent de terrain', influencer: 'Influenceur', loomodex: 'Loomodex',
};

const METHOD: Record<string, string> = {
  cash: 'Espèces', orange_money: 'Orange Money', mtn_momo: 'MTN Mobile Money', bank_transfer: 'Virement bancaire', other: 'Autre',
};

/** Ledger dates are GMT ("2026-12-05T10:00:00", no zone) → local time like the chat. */
const when = (s?: string | null) => (s ? chatTime(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z') : '');

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: on ? LMX.navy : LMX.surface, borderWidth: 1, borderColor: on ? LMX.navy : LMX.border }}>
      <Text style={{ fontSize: 12, fontFamily: sans(600), color: on ? '#fff' : LMX.ink70 }}>{label}</Text>
    </Pressable>
  );
}

function RoleHeader({ title, onRefresh }: { title: string; onRefresh?: () => void }) {
  const nav = useNavigation<any>();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
      {nav.canGoBack() && <IconBtn icon="chevL" onPress={() => nav.goBack()} />}
      <View style={{ flex: 1, paddingLeft: nav.canGoBack() ? 0 : 4 }}>
        <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Comptabilité')}</Text>
        <Text style={{ fontSize: 17, fontFamily: sans(700), color: LMX.ink, marginTop: 1 }}>{title}</Text>
      </View>
      {onRefresh && <IconBtn icon="refresh" onPress={onRefresh} />}
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={{ paddingVertical: 40, alignItems: 'center', paddingHorizontal: 24, gap: 8 }}>{children}</View>;
}

/** Payments, subscriptions, ledger and reports: the website. */
function WebsiteNote() {
  return (
    <View style={{ backgroundColor: LMX.brandSoft, borderRadius: LMX.r.lg, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
        <Icon name="receipt" size={15} color={LMX.brand} />
        <Text style={{ flex: 1, fontSize: 12.5, color: LMX.ink70, lineHeight: 18 }}>
          {t('Paiements aux bénéficiaires, abonnements, recherche dans le journal et rapports : sur le site web.')}
        </Text>
      </View>
      <Button size="sm" variant="soft" icon="arrowR" onPress={() => Linking.openURL(ACCOUNTANT_WEB_URL).catch(() => {})}>{t('Ouvrir le tableau de bord comptable')}</Button>
    </View>
  );
}

// ── Aperçu ──────────────────────────────────────────────────────

type Period = 'today' | 'week' | 'month';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: "Aujourd'hui" },
  { key: 'week',  label: '7 jours' },
  { key: 'month', label: 'Ce mois' },
];

function rangeFor(p: Period): { from: string; to: string } {
  const to = todayYmd();
  const d = new Date();
  if (p === 'week') d.setDate(d.getDate() - 6);
  if (p === 'month') d.setDate(1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { from: p === 'today' ? to : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, to };
}

function Kpi({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <View style={{ width: '48.5%', backgroundColor: LMX.surface, borderRadius: 12, borderWidth: 1, borderColor: LMX.border, padding: 11, gap: 4 }}>
      <Text numberOfLines={2} style={{ fontSize: 11, color: LMX.ink50, fontFamily: sans(500), lineHeight: 14 }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 14.5, fontFamily: mono(700), color: color ?? LMX.ink }}>{gnf(value || 0)}</Text>
    </View>
  );
}

function KpiGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 11, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}>{children}</View>
    </View>
  );
}

function OverviewKpis({ o }: { o: AccountantOverview }) {
  return (
    <>
      <KpiGroup title={t('Argent des produits (encaissé à la livraison)')}>
        <Kpi label={t('Encaissé par livreurs et partenaires')} value={o.cash_collected} color={LMX.brand} />
        <Kpi label={t('Dépôts confirmés')} value={o.deposits_confirmed} color={LMX.emerald} />
        <Kpi label={t('Dépôts à vérifier ({n})', { n: o.deposits_waiting_count })} value={o.deposits_waiting} color={LMX.accent} />
        <Kpi label={t('Encore détenu par les livreurs Loomodex')} value={o.held_by_drivers} color={LMX.rose} />
        <Kpi label={t('Encore détenu par les partenaires')} value={o.held_by_partners} color={LMX.rose} />
      </KpiGroup>
      <KpiGroup title={t('Revenus Loomodex')}>
        <Kpi label={t('Frais de livraison reçus')} value={o.delivery_fees} color={LMX.brand} />
        <Kpi label={t('Commission sur les ventes')} value={o.loomodex_product_commission} color={LMX.emerald} />
        <Kpi label={t('Commission sur la livraison')} value={o.loomodex_delivery_commission} color={LMX.emerald} />
        <Kpi label={t('Ventes propres Loomodex')} value={o.loomodex_own_sales} />
        <Kpi label={t('Abonnements des plans')} value={o.subscriptions} />
      </KpiGroup>
      <KpiGroup title={t('Dû aux bénéficiaires')}>
        <Kpi label={t('Gains nets des vendeurs')} value={o.seller_earnings} />
        <Kpi label={t('Gains livreurs et partenaires')} value={o.driver_partner_earnings} />
        <Kpi label={t('Commissions agents de terrain')} value={o.agent_commissions} />
        <Kpi label={t('Commissions influenceurs')} value={o.influencer_commissions} />
      </KpiGroup>
      <KpiGroup title={t('Paiements')}>
        <Kpi label={t('Paiements confirmés')} value={o.payments_confirmed} color={LMX.emerald} />
        <Kpi label={t('En attente de confirmation')} value={o.payments_awaiting} color={LMX.accent} />
        <Kpi label={t('Écarts signalés ({n})', { n: o.payments_disputed_count })} value={o.payments_disputed} color={LMX.rose} />
        <Kpi label={t('Total encore dû aux bénéficiaires')} value={o.owed_to_beneficiaries} color={LMX.brand} />
      </KpiGroup>
      <Text style={{ fontSize: 11, color: LMX.ink50, lineHeight: 16 }}>
        {t('Les montants détenus et dus sont des totaux cumulés (depuis le début) ; les autres chiffres couvrent la période choisie.')}
      </Text>
    </>
  );
}

export function ScreenAccountant() {
  const nav = useNavigation<any>();
  const [period, setPeriod] = useState<Period>('today');
  const [refreshing, setRefreshing] = useState(false);
  const range = useMemo(() => rangeFor(period), [period]);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['acc-overview', range.from, range.to], queryFn: () => accountantApi.overview(range) });
  useFocusEffect(useCallback(() => { refetch(); }, [refetch]));
  const onPull = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader title={t('Aperçu')} onRefresh={() => refetch()} />
      <View style={{ paddingHorizontal: 16, gap: 14, paddingBottom: 16 }}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {PERIODS.map(p => <Chip key={p.key} label={t(p.label)} on={period === p.key} onPress={() => setPeriod(p.key)} />)}
        </View>

        {isLoading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
        : error && !data ? <ErrorState message={friendlyError(error)} onRetry={() => refetch()} />
        : data ? (
          <>
            {data.deposits_waiting_count > 0 && (
              <Pressable onPress={() => nav.navigate('AccountantDeposits')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: LMX.accentSoft, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.accent + '55', padding: 14 }}>
                <Icon name="money" size={18} color={LMX.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{t('Dépôts à confirmer ({n})', { n: data.deposits_waiting_count })}</Text>
                  <Text style={{ fontSize: 12, color: LMX.ink70, marginTop: 2 }}>{t('Total déclaré : {a}', { a: gnf(data.deposits_waiting) })}</Text>
                </View>
                <Icon name="chevR" size={16} color={LMX.ink50} />
              </Pressable>
            )}
            <OverviewKpis o={data} />
          </>
        ) : null}

        <WebsiteNote />
      </View>
    </Screen>
  );
}

// ── Dépôts ──────────────────────────────────────────────────────

const DEP_FILTERS: { key: string; label: string; statuses: string[] }[] = [
  { key: 'waiting',   label: 'À vérifier', statuses: ['awaiting_verification'] },
  { key: 'confirmed', label: 'Confirmés',  statuses: ['confirmed', 'partially_confirmed'] },
  { key: 'rejected',  label: 'Refusés',    statuses: ['rejected'] },
  { key: 'all',       label: 'Tous',       statuses: [] },
];

function DepositCard({ e, busy, onConfirm, onPartial, onReject }: {
  e: LedgerEntry; busy: boolean; onConfirm: () => void; onPartial: () => void; onReject: () => void;
}) {
  const st = STATUS[e.status] ?? { label: e.status, color: LMX.ink50 };
  const declared = e.declared_amount ?? e.amount;
  const showConfirmed = e.confirmed_amount != null && e.confirmed_amount !== declared;
  return (
    <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: e.status === 'awaiting_verification' ? LMX.accent + '55' : LMX.border, padding: 12, gap: 5 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11.5, fontFamily: mono(600), color: LMX.ink50 }}>{e.ref} · {when(e.created_at)}</Text>
          <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink, marginTop: 2 }}>{e.party_name}</Text>
          <Text style={{ fontSize: 11.5, color: LMX.ink50 }}>{t(PARTY[e.party_type] || e.party_type)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Text style={{ fontSize: 15, fontFamily: mono(700), color: LMX.ink }}>{gnf(declared)}</Text>
          <Pill label={tServer(st.label)} color={st.color} />
        </View>
      </View>
      <Text style={{ fontSize: 12, color: LMX.ink70 }}>
        {t(METHOD[e.method] || e.method || '—')}{e.reference ? ` · ${t('Réf. {r}', { r: e.reference })}` : ''}
      </Text>
      {showConfirmed && <Text style={{ fontSize: 12, fontFamily: sans(700), color: LMX.brand }}>{t('Confirmé : {a}', { a: gnf(e.confirmed_amount ?? 0) })}</Text>}
      {!!e.note && <Text style={{ fontSize: 12, color: LMX.ink70 }}>{tNote(e.note)}</Text>}
      {!!e.attachment_url && (
        <Pressable onPress={() => Linking.openURL(e.attachment_url!).catch(() => {})} hitSlop={6} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Icon name="image" size={13} color={LMX.brand} />
          <Text style={{ fontSize: 12, fontFamily: sans(600), color: LMX.brand }}>{t('Voir la preuve')}</Text>
        </Pressable>
      )}
      {e.status === 'awaiting_verification' && (
        <View style={{ gap: 6, marginTop: 4 }}>
          <Button full size="sm" icon="check" disabled={busy} onPress={onConfirm}>{busy ? '…' : t('Confirmer {a}', { a: gnf(declared) })}</Button>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Button size="sm" variant="ghost" disabled={busy} onPress={onPartial} style={{ flex: 1 }}>{t('Partiellement reçu')}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onPress={onReject} style={{ flex: 1 }}>{t('Rejeter')}</Button>
          </View>
        </View>
      )}
    </View>
  );
}

export function ScreenAccountantDeposits() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState('waiting');
  const statuses = DEP_FILTERS.find(f => f.key === filter)?.statuses ?? [];
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['acc-deposits', filter], queryFn: () => accountantApi.deposits(statuses) });
  useFocusEffect(useCallback(() => { refetch(); }, [refetch]));
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<{ entry: LedgerEntry; decision: Exclude<DepositDecision, 'confirm'> } | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const onPull = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  const verify = async (e: LedgerEntry, decision: DepositDecision, d: { amount?: number; note?: string } = {}) => {
    setBusyId(e.id);
    try {
      await accountantApi.verifyDeposit(e.id, decision, d);
      setSheet(null);
      qc.invalidateQueries({ queryKey: ['acc-deposits'] });
      qc.invalidateQueries({ queryKey: ['acc-overview'] });
      qc.invalidateQueries({ queryKey: ['acc-ben'] });
      Alert.alert(decision === 'confirm' ? t('Dépôt confirmé.') : decision === 'partial' ? t('Dépôt partiellement confirmé.') : t('Dépôt refusé.'));
    } catch (err) { Alert.alert(t('Erreur'), friendlyError(err)); }
    finally { setBusyId(null); }
  };

  const confirm = (e: LedgerEntry) => {
    const declared = e.declared_amount ?? e.amount;
    Alert.alert(t('Confirmer le dépôt'), t('Confirmez-vous avoir reçu la totalité, soit {a} ?', { a: gnf(declared) }), [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Confirmer'), onPress: () => verify(e, 'confirm') },
    ]);
  };
  const openSheet = (e: LedgerEntry, decision: 'partial' | 'reject') => { setAmount(''); setNote(''); setSheet({ entry: e, decision }); };
  const submitSheet = () => {
    if (!sheet) return;
    const declared = sheet.entry.declared_amount ?? sheet.entry.amount;
    if (sheet.decision === 'partial') {
      const a = Number(amount.replace(/\D/g, ''));
      if (!a || a <= 0 || a >= declared) { Alert.alert(t('Montant invalide'), t('Le montant reçu doit être supérieur à zéro et inférieur au montant déclaré.')); return; }
      if (!note.trim()) { Alert.alert(t('Motif requis'), t('Veuillez indiquer la raison.')); return; }
      verify(sheet.entry, 'partial', { amount: a, note: note.trim() });
    } else {
      if (!note.trim()) { Alert.alert(t('Motif requis'), t('Veuillez indiquer la raison du refus.')); return; }
      verify(sheet.entry, 'reject', { note: note.trim() });
    }
  };

  const entries = data?.entries ?? [];
  const declared = sheet ? (sheet.entry.declared_amount ?? sheet.entry.amount) : 0;

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader title={t('Dépôts')} onRefresh={() => refetch()} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
        {DEP_FILTERS.map(f => <Chip key={f.key} label={t(f.label)} on={filter === f.key} onPress={() => setFilter(f.key)} />)}
      </ScrollView>
      {isLoading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
      : error && !data ? <ErrorState message={friendlyError(error)} onRetry={() => refetch()} />
      : (
        <View style={{ padding: 16, gap: 10 }}>
          {entries.length === 0 && (
            <Centered>
              <Icon name="checkCircle" size={28} color={LMX.ink30} />
              <Text style={{ fontSize: 13, color: LMX.ink50, textAlign: 'center' }}>{filter === 'waiting' ? t('Aucun dépôt à vérifier.') : t('Aucun dépôt ici.')}</Text>
            </Centered>
          )}
          {entries.map(e => (
            <DepositCard key={e.id} e={e} busy={busyId === e.id}
              onConfirm={() => confirm(e)} onPartial={() => openSheet(e, 'partial')} onReject={() => openSheet(e, 'reject')} />
          ))}
          {(data?.total ?? 0) > entries.length && (
            <Text style={{ fontSize: 11.5, color: LMX.ink50, textAlign: 'center' }}>{t('{n} dépôts affichés sur {total} — la liste complète est sur le site web.', { n: entries.length, total: data?.total ?? 0 })}</Text>
          )}
        </View>
      )}

      <Sheet visible={!!sheet} title={sheet?.decision === 'partial' ? t('Partiellement reçu') : t('Rejeter le dépôt')}
        subtitle={sheet ? `${sheet.entry.ref} · ${sheet.entry.party_name} · ${t('Déclaré : {a}', { a: gnf(declared) })}` : undefined}
        onClose={() => setSheet(null)}
        footer={<Button variant={sheet?.decision === 'reject' ? 'primary' : 'accent'} full disabled={busyId !== null} onPress={submitSheet}>
          {busyId !== null ? t('Enregistrement…') : t('Enregistrer')}
        </Button>}>
        {sheet?.decision === 'partial' && (
          <TextArea label={t('Montant réellement reçu (GNF)')} value={amount} onChangeText={v => setAmount(v.replace(/\D/g, ''))} keyboardType="number-pad" lines={1} placeholder="0" />
        )}
        {sheet?.decision === 'partial' && Number(amount) > 0 && <Text style={{ fontSize: 12, color: LMX.ink50 }}>{gnf(Number(amount))}</Text>}
        <TextArea label={t('Motif (obligatoire)')} value={note} onChangeText={setNote} placeholder={t('Expliquez pourquoi…')} lines={3} />
        <Text style={{ fontSize: 11, color: LMX.ink50 }}>{t('La personne qui a déclaré le dépôt est notifiée avec ce motif.')}</Text>
      </Sheet>
    </Screen>
  );
}

// ── Soldes ──────────────────────────────────────────────────────

const BEN_TYPES: { key: PartyType; label: string }[] = [
  { key: 'seller',     label: 'Vendeurs' },
  { key: 'driver',     label: 'Livreurs' },
  { key: 'partner',    label: 'Partenaires' },
  { key: 'agent',      label: 'Agents' },
  { key: 'influencer', label: 'Influenceurs' },
];

function BalanceRow({ b }: { b: FinanceProfile }) {
  const e = b.earnings;
  return (
    <View style={{ backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border, padding: 12, gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontFamily: sans(700), color: LMX.ink }}>{b.name}</Text>
          <Text style={{ fontSize: 11.5, color: LMX.ink50 }}>
            {t(PARTY[b.party_type] || b.party_type)}
            {b.plan ? ` · ${b.plan.label} (${b.plan.commission} %)` : ''}
            {b.party_type === 'driver' ? ` · ${b.paid_by_partner ? t('Livreur de partenaire') : tServer(b.contract?.label)}` : ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 10, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Solde dû')}</Text>
          <Text style={{ fontSize: 15, fontFamily: mono(700), color: e.balance > 0 ? LMX.ink : LMX.ink50 }}>{gnf(e.balance)}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 11.5, color: LMX.ink70 }}>
        {t('Gagné {a}', { a: gnf(e.earned) })} · {t('Payé {a}', { a: gnf(e.paid_confirmed) })}{e.paid_awaiting ? ` · ${t('En attente {a}', { a: gnf(e.paid_awaiting) })}` : ''}
      </Text>
      {!!b.cash && (
        <Text style={{ fontSize: 11.5, color: b.cash.to_remit > 0 ? LMX.rose : LMX.ink50, fontFamily: sans(600) }}>
          {t('À reverser à Loomodex : {a}', { a: gnf(b.cash.to_remit) })}
        </Text>
      )}
    </View>
  );
}

export function ScreenAccountantBalances() {
  const [type, setType] = useState<PartyType>('seller');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['acc-ben', type], queryFn: () => accountantApi.beneficiaries(type) });
  const onPull = async () => { setRefreshing(true); try { await refetch(); } finally { setRefreshing(false); } };

  const q = search.trim().toLowerCase();
  const list = (data?.beneficiaries ?? []).filter(b => !q || b.name.toLowerCase().includes(q));
  const totalOwed = list.reduce((n, b) => n + Math.max(0, b.earnings.balance), 0);

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={LMX.brand} colors={[LMX.brand]} />}>
      <RoleHeader title={t('Soldes')} onRefresh={() => refetch()} />
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {BEN_TYPES.map(b => <Chip key={b.key} label={t(b.label)} on={type === b.key} onPress={() => setType(b.key)} />)}
        </ScrollView>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: LMX.surface, borderRadius: 10, borderWidth: 1, borderColor: LMX.border, paddingHorizontal: 10, minHeight: 42 }}>
          <Icon name="search" size={15} color={LMX.ink50} />
          <TextInput value={search} onChangeText={setSearch} placeholder={t('Rechercher un nom')} placeholderTextColor={LMX.ink30} returnKeyType="search" style={{ flex: 1, fontSize: 13.5, color: LMX.ink }} />
          {!!search && <Pressable onPress={() => setSearch('')} hitSlop={8}><Icon name="close" size={14} color={LMX.ink50} /></Pressable>}
        </View>
      </View>
      {isLoading ? <Centered><ActivityIndicator color={LMX.brand} /></Centered>
      : error && !data ? <ErrorState message={friendlyError(error)} onRetry={() => refetch()} />
      : (
        <View style={{ padding: 16, gap: 10 }}>
          {list.length > 0 && <Text style={{ fontSize: 12, color: LMX.ink50 }}>{t('{n} bénéficiaire(s) · total dû {a}', { n: list.length, a: gnf(totalOwed) })}</Text>}
          {list.length === 0 && (
            <Centered>
              <Icon name="wallet" size={28} color={LMX.ink30} />
              <Text style={{ fontSize: 13, color: LMX.ink50, textAlign: 'center' }}>{q ? t('Aucun résultat.') : t('Personne dans cette catégorie pour le moment.')}</Text>
            </Centered>
          )}
          {list.map(b => <BalanceRow key={`${b.party_type}:${b.party_id}`} b={b} />)}
        </View>
      )}
    </Screen>
  );
}
