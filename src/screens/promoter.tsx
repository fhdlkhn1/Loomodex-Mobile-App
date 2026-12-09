import React, { useState } from 'react';
import { View, Text, Pressable, Share, Alert, ActivityIndicator } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { LMX, sans, mono, gnf } from '../theme';
import { Button } from '../components';
import { ErrorBanner } from '../components/StaffKit';
import { friendlyError } from '../api/client';
import { financeApi, AgentInfo, InfluencerInfo } from '../api/finance';
import { t, tServer, getLanguage } from '../i18n';

/**
 * Field agents (lmx_field_agent) and influencers (lmx_influencer): their code card with Copy / Share,
 * their rate (read from the API), and what the code brought in — recruited sellers for an agent,
 * orders placed with the code for an influencer. Shown at the top of "Mes finances" (their home),
 * whose earnings card and ledger lines are reused as they are.
 */

const card = { backgroundColor: LMX.surface, borderRadius: LMX.r.lg, borderWidth: 1, borderColor: LMX.border } as const;
const SHOWN = 20;

/** "8" → "8", 8.5 → "8,5" in French. */
const pct = (n: number) => { const s = String(Number(n) || 0); return getLanguage() === 'en' ? s : s.replace('.', ','); };

function CodeCard({ code, kicker, explain, shareText, copyValue }: { code: string; kicker: string; explain: string; shareText: string; copyValue: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await Clipboard.setStringAsync(copyValue); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { Alert.alert(t('Erreur'), t('Copie impossible.')); }
  };
  const share = () => { Share.share({ message: shareText }).catch(() => {}); };
  return (
    <View style={{ backgroundColor: LMX.navy, borderRadius: LMX.r.lg, padding: 16, gap: 12 }}>
      <Text style={{ fontSize: 11, color: '#fff', opacity: 0.7, textTransform: 'uppercase', fontFamily: sans(600) }}>{kicker}</Text>
      <Text selectable style={{ fontSize: 32, letterSpacing: 3, fontFamily: mono(700), color: '#fff', textAlign: 'center' }}>{code}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button full size="sm" variant="soft" icon={copied ? 'check' : undefined} onPress={copy}>{copied ? t('Copié') : t('Copier')}</Button></View>
        <View style={{ flex: 1 }}><Button full size="sm" variant="accent" icon="share" onPress={share}>{t('Partager')}</Button></View>
      </View>
      <Text style={{ fontSize: 12, color: '#fff', opacity: 0.8, lineHeight: 17 }}>{explain}</Text>
    </View>
  );
}

function AgentSection({ a }: { a: AgentInfo }) {
  const [all, setAll] = useState(false);
  const list = all ? a.sellers : a.sellers.slice(0, SHOWN);
  return (
    <>
      <CodeCard
        code={a.code}
        kicker={t('Mon code agent')}
        explain={t('Les vendeurs saisissent ce code à leur inscription. Vous gagnez {r} % de la commission Loomodex sur leurs ventes livrées et sur leurs abonnements.', { r: pct(a.rate) })}
        copyValue={a.registration_link || a.code}
        shareText={t("Ouvrez votre boutique sur Loomodex avec mon code agent {c} : {l}", { c: a.code, l: a.registration_link })}
      />
      <View style={card}>
        <Text style={{ fontSize: 12, fontFamily: sans(700), color: LMX.ink, padding: 12, paddingBottom: 4 }}>{t('Vendeurs recrutés ({n})', { n: a.sellers.length })}</Text>
        {a.sellers.length === 0 ? (
          <Text style={{ fontSize: 12.5, color: LMX.ink50, padding: 12, paddingTop: 4 }}>{t("Aucun vendeur pour le moment. Partagez votre lien d'inscription.")}</Text>
        ) : list.map((s, i) => (
          <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: LMX.hairline }}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 13, fontFamily: sans(600), color: LMX.ink }}>{s.name}</Text>
              <Text style={{ fontSize: 11.5, color: LMX.ink50, marginTop: 2 }}>
                {s.plan?.label ? t('Plan {p}', { p: s.plan.label }) : '—'} · {t('{n} commande(s) livrée(s)', { n: s.orders })}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 10, color: LMX.ink50, textTransform: 'uppercase', fontFamily: sans(600) }}>{t('Ma commission')}</Text>
              <Text style={{ fontSize: 13, fontFamily: mono(700), color: LMX.emerald }}>{gnf(s.my_commission)}</Text>
            </View>
          </View>
        ))}
        {a.sellers.length > SHOWN && (
          <Pressable onPress={() => setAll(v => !v)} style={{ padding: 12, alignItems: 'center', borderTopWidth: 1, borderTopColor: LMX.hairline }}>
            <Text style={{ fontSize: 12, fontFamily: sans(600), color: LMX.brand }}>{all ? t('Voir moins') : t('Voir tout ({n})', { n: a.sellers.length })}</Text>
          </Pressable>
        )}
      </View>
    </>
  );
}

function InfluencerSection({ inf }: { inf: InfluencerInfo }) {
  const [all, setAll] = useState(false);
  const list = all ? inf.orders : inf.orders.slice(0, SHOWN);
  return (
    <>
      <CodeCard
        code={inf.code}
        kicker={t('Mon code promo')}
        explain={t('Les clients saisissent ce code lors de la commande. Vous gagnez {r} % de la commission Loomodex sur chaque commande livrée avec votre code.', { r: pct(inf.rate) })}
        copyValue={inf.code}
        shareText={t('Utilisez mon code {c} lors de vos achats sur Loomodex : https://loomodex.com', { c: inf.code })}
      />
      <View style={card}>
        <Text style={{ fontSize: 12, fontFamily: sans(700), color: LMX.ink, padding: 12, paddingBottom: 4 }}>{t('Commandes avec mon code ({n})', { n: inf.orders.length })}</Text>
        {inf.orders.length === 0 ? (
          <Text style={{ fontSize: 12.5, color: LMX.ink50, padding: 12, paddingTop: 4 }}>{t('Aucune commande avec votre code pour le moment. Partagez-le !')}</Text>
        ) : list.map((o, i) => (
          <View key={o.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: LMX.hairline }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontFamily: mono(700), color: LMX.ink }}>#{o.number}</Text>
              <Text style={{ fontSize: 11.5, color: LMX.ink50, marginTop: 2 }}>{o.date.split('-').reverse().join('/')} · {tServer(o.status)}</Text>
            </View>
            <Text style={{ fontSize: 13, fontFamily: mono(700), color: o.commission > 0 ? LMX.emerald : LMX.ink50 }}>{gnf(o.commission)}</Text>
          </View>
        ))}
        {inf.orders.length > SHOWN && (
          <Pressable onPress={() => setAll(v => !v)} style={{ padding: 12, alignItems: 'center', borderTopWidth: 1, borderTopColor: LMX.hairline }}>
            <Text style={{ fontSize: 12, fontFamily: sans(600), color: LMX.brand }}>{all ? t('Voir moins') : t('Voir tout ({n})', { n: inf.orders.length })}</Text>
          </Pressable>
        )}
        {inf.orders.length > 0 && <Text style={{ fontSize: 11, color: LMX.ink50, paddingHorizontal: 12, paddingBottom: 12 }}>{t('La commission est comptée une fois la commande livrée.')}</Text>}
      </View>
    </>
  );
}

/** Code card + list for the agent / influencer profile shown in "Mes finances" (reloaded with it via ['promoter']). */
export function PromoterSection({ kind }: { kind: 'agent' | 'influencer' }) {
  const q = useQuery<AgentInfo | InfluencerInfo>({
    queryKey: ['promoter', kind],
    queryFn: () => (kind === 'agent' ? financeApi.agent() : financeApi.influencer()),
  });
  if (q.isLoading) return <View style={{ paddingVertical: 20 }}><ActivityIndicator color={LMX.brand} /></View>;
  if (q.error || !q.data) return <ErrorBanner message={friendlyError(q.error)} onRetry={() => q.refetch()} />;
  return kind === 'agent' ? <AgentSection a={q.data as AgentInfo} /> : <InfluencerSection inf={q.data as InfluencerInfo} />;
}

