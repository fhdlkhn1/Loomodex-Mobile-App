import { get, post } from './client';
import { LedgerEntry, FinanceProfile, PartyType } from './finance';

/**
 * Accountant (role lmx_accountant) — same endpoints as the website page /accountant-dashboard/
 * (plugin finance/routes.php). Payments, subscriptions, ledger search and reports stay on the website.
 */

export interface AccountantOverview {
  range: { from?: string; to?: string };
  cash_collected: number;
  deposits_confirmed: number;
  deposits_waiting: number;
  deposits_waiting_count: number;
  held_by_drivers: number;
  held_by_partners: number;
  delivery_fees: number;
  loomodex_product_commission: number;
  loomodex_delivery_commission: number;
  loomodex_own_sales: number;
  subscriptions: number;
  seller_earnings: number;
  driver_partner_earnings: number;
  agent_commissions: number;
  influencer_commissions: number;
  payments_confirmed: number;
  payments_awaiting: number;
  payments_disputed: number;
  payments_disputed_count: number;
  owed_to_beneficiaries: number;
  currency: string;
}

export type DepositDecision = 'confirm' | 'partial' | 'reject';

const qs = (o: Record<string, string | number | undefined>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};

export const accountantApi = {
  overview: (range: { from?: string; to?: string }) => get<AccountantOverview>(`/accountant/overview${qs(range)}`, true),
  /** statuses empty → every deposit. */
  deposits: (statuses: string[]) => {
    const st = statuses.map(s => `status[]=${encodeURIComponent(s)}`).join('&');
    return get<{ entries: LedgerEntry[]; total: number }>(`/accountant/deposits?per_page=100${st ? `&${st}` : ''}`, true);
  },
  verifyDeposit: (id: number, decision: DepositDecision, d: { amount?: number; note?: string } = {}) =>
    post<{ success: boolean; entry: LedgerEntry }>(`/accountant/deposits/${id}/verify`, { decision, ...d }, true),
  beneficiaries: (type: PartyType) => get<{ beneficiaries: FinanceProfile[] }>(`/accountant/beneficiaries${qs({ party_type: type })}`, true),
};
