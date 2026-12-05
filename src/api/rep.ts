import { get, post } from './client';
import { StoreCaseDetail, CaseMessage, StoreMode } from './products';

/**
 * Store representatives (role lmx_representative) — same endpoints as the website page
 * /representative-dashboard/ (plugin stores/rep.php, cases.php, quotes.php).
 */

export type RepProductStatus = 'published' | 'unavailable' | 'draft';

export interface RepStore { id: number; name: string; mode: StoreMode; price_display: string; status: string }
export interface RepMe { stores: RepStore[]; categories: { id: number; name: string; parent: number }[]; units: Record<string, string> }

export interface RepProduct {
  id: number;
  name: string;
  status: RepProductStatus;
  store_id: number;
  /** Regular price as stored by WooCommerce ('' when none). */
  price: string;
  images: { id: number; url: string | false }[];
  url: string;
  updated_at: string | null;
}

/** A request as the representative sees it: the customer is anonymised ("Customer AB12C"). */
export interface RepCase extends Omit<StoreCaseDetail, 'unread'> {
  customer: string;
  unread?: number;
  type_label?: string;
  order?: { number: string; status: string; status_label: string };
}

export interface RepProposalLine {
  product_id: number | null;
  name: string;
  qty: number;
  unit_cost: string;
  cost_currency: string;
}

export const repApi = {
  me: () => get<RepMe>('/rep/me', true),
  products: (storeId?: number) => get<{ products: RepProduct[] }>(`/rep/products${storeId ? `?store_id=${storeId}` : ''}`, true),
  /** Quick update: only the changed field is sent (status or price); the rest of the product is untouched. */
  updateProduct: (id: number, storeId: number, patch: { status?: RepProductStatus; price?: string }) =>
    post<{ success: boolean; product: RepProduct }>(`/rep/products/${id}`, { store_id: storeId, ...patch }, true),
  cases: () => get<{ cases: RepCase[] }>('/rep/cases', true),
  /** Request detail for the representative: his own proposals only, customer anonymised. */
  get: (id: number) => get<RepCase & { role: string }>(`/cases/${id}`, true),
  /** The representative only has the internal channel (Customer Service ↔ representative). */
  messages: (id: number, after = 0) => get<{ messages: CaseMessage[] }>(`/cases/${id}/messages?channel=internal${after ? `&after=${after}` : ''}`, true),
  send: (id: number, body: string) => post<{ messages: CaseMessage[] }>(`/cases/${id}/messages`, { channel: 'internal', body }, true),
  proposal: (id: number, d: { lines: RepProposalLine[]; timing?: string; notes?: string }) =>
    post<RepCase>(`/rep/cases/${id}/proposal`, d, true),
};
