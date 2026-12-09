import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EN } from './en';
import { queryClient } from '../queryClient';

/**
 * App translations. French is the source language: every UI string is written in French
 * and wrapped in t('…'). In English mode t() looks the French text up in the EN dictionary
 * (src/i18n/en/*.ts) and falls back to French when an entry is missing, so nothing ever
 * renders blank. Placeholders use {name}: t('Commande {n}', { n: '#123' }).
 */
export type Lang = 'fr' | 'en';

const STORAGE_KEY = 'lmx_lang';
let current: Lang = 'fr';

export function getLanguage(): Lang {
  return current;
}

export function t(fr: string, vars?: Record<string, string | number>): string {
  let out = current === 'en' ? (EN[fr] ?? fr) : fr;
  if (vars) {
    for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]));
  }
  return out;
}

/**
 * Labels some API endpoints still return in ENGLISH (WooCommerce status names, the plugin's
 * stores / quotations / appointments / finance constants). Mapped to the French source so
 * the app never shows them in English in French mode; t() then gives English back in EN mode.
 */
const SERVER_EN_TO_FR: Record<string, string> = {
  // WooCommerce / Loomodex order statuses (wc_get_order_status_name, loomodex_get_status_label)
  'Pending payment': 'En attente de paiement',
  'Pending': 'En attente',
  'Processing': 'En cours de traitement',
  'On hold': 'En attente',
  'Completed': 'Terminée',
  'Cancelled': 'Annulée',
  'Refunded': 'Remboursée',
  'Failed': 'Échouée',
  'Draft': 'Brouillon',
  'Packed': 'Emballée',
  'Ready for Dispatch': "Prête pour l'expédition",
  'Ready for dispatch': "Prête pour l'expédition",
  'Confirmed': 'Confirmée',
  'Assigned to Driver': 'Livreur assigné',
  'Driver assigned': 'Livreur assigné',
  'Out for Delivery': 'En cours de livraison',
  'Out for delivery': 'En cours de livraison',
  'Driver Arrived': 'Livreur arrivé',
  'Driver arrived': 'Livreur arrivé',
  'OTP Pending': 'Code de livraison en attente',
  'OTP Verified': 'Livrée',
  'Delivered': 'Livrée',
  'Delivery Failed': 'Échec de livraison',
  'Delivery failed': 'Échec de livraison',
  // Stores module: request statuses / types (LMX_CASE_STATUSES, LMX_CASE_TYPES)
  'Received': 'Reçue',
  'Under review': 'En cours de traitement',
  'Additional information required': 'Informations demandées',
  'Internal proposal awaiting review': 'Proposition à vérifier',
  'Quotation sent': 'Devis envoyé',
  'Closed without purchase': 'Clôturée',
  'Converted to order': 'Commandée',
  'Price request': 'Demande de prix',
  'Find a product': 'Recherche de produit',
  'Appointment request': 'Demande de rendez-vous',
  // Quotations (LMX_QUOTE_STATUSES)
  'Awaiting your answer': 'En attente de votre réponse',
  'Awaiting Customer Service confirmation': 'En attente de confirmation du service client',
  'Declined': 'Refusé',
  'Confirmed quotation': 'Devis confirmé',
  'Replaced by a new version': 'Remplacé par une nouvelle version',
  'Ordered': 'Commandé',
  'Proposal awaiting review': 'Proposition à vérifier',
  'Proposal reviewed': 'Proposition vérifiée',
  // Appointments (LMX_APPT_STATUSES)
  'Requested': 'Demandé',
  'Attended': 'Effectué',
  'Did not attend': 'Absent',
  // Finance settings (driver contracts, payment methods), sales units
  'Independent driver': 'Livreur indépendant',
  '35% contract': 'Contrat 35 %',
  'Cash': 'Espèces',
  'Bank transfer': 'Virement bancaire',
  'Other': 'Autre',
  'Piece': 'Pièce',
  'Set': 'Lot',
  // Quotation chat authors, delivery quote fallbacks
  'Loomodex Customer Service': 'Service client Loomodex',
  'Customer': 'Client',
  'Standard Delivery': 'Livraison standard',
  'Express delivery': 'Livraison express',
};

/**
 * t() for a label that comes from the server: French labels go through t() as usual, the
 * known English ones (see SERVER_EN_TO_FR) are first turned into their French source.
 */
export function tServer(label: string | null | undefined): string {
  if (!label) return '';
  const key = label.trim();
  return t(SERVER_EN_TO_FR[key] ?? key);
}

/**
 * Finance ledger notes written by the server in English ("Seller #12 · plan Pro",
 * "Subscription of seller #12", "Pro · 3 month(s) · until 2027-01-01"). French mode: the
 * generic English words are replaced; the rest (names, free text) is left untouched.
 */
export function tNote(note: string | null | undefined): string {
  if (!note) return '';
  if (current === 'en') return note;
  return note
    .replace(/\bSubscription of seller\b/g, 'Abonnement du vendeur')
    .replace(/\bSeller\b/g, 'Vendeur')
    .replace(/\bDriver\b/g, 'Livreur')
    .replace(/\bInfluencer\b/g, 'Influenceur')
    .replace(/\bPartner\b/g, 'Partenaire')
    .replace(/\bmonth\(s\)/g, 'mois')
    .replace(/\buntil\b/g, "jusqu'au")
    .replace(/\bIndependent driver\b/g, 'Livreur indépendant')
    .replace(/\b35% contract\b/g, 'Contrat 35 %');
}

/** BCP-47 locale for dates (toLocaleDateString etc.). */
export function locale(): string {
  return current === 'en' ? 'en-GB' : 'fr-FR';
}

interface LanguageState {
  lang: Lang;
  setLang: (l: Lang) => Promise<void>;
}

const LanguageContext = createContext<LanguageState>({ lang: 'fr', setLang: async () => {} });

/**
 * Loads the saved language before the app renders, and remounts its children when the
 * language changes so every screen re-renders with the new strings.
 */
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then(v => { current = v === 'en' ? 'en' : 'fr'; setLangState(current); })
      .catch(() => setLangState('fr'));
  }, []);

  const setLang = useCallback(async (l: Lang) => {
    current = l;
    try { await AsyncStorage.setItem(STORAGE_KEY, l); } catch {}
    // Server texts (home, statuses, store hours, notifications…) come back in the request
    // language: drop the cache so the remounted screens refetch them in the new language.
    queryClient.clear();
    setLangState(l);
  }, []);

  if (!lang) return null;
  return (
    <LanguageContext.Provider value={{ lang, setLang }}>
      <React.Fragment key={lang}>{children}</React.Fragment>
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
