import AsyncStorage from '@react-native-async-storage/async-storage';
import { get, post, API_BASE, ApiError } from './client';
import { t, getLanguage } from '../i18n';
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
  // Full shape (lmx_rep_format) — used by the product editor.
  description?: string;
  /** Short description ("Specifications" on the website). */
  specs?: string;
  categories?: number[];
  variants?: { name: string; values: string[] }[];
  sales_unit?: string;
  unit_pieces?: number | null;
  min_qty?: number;
  sourcing_days?: string;
  availability?: string;
  weight?: string; length?: string; width?: string; height?: string;
  /** Internal purchasing cost — never shown to customers. */
  purchase_cost?: string;
  purchase_currency?: string;
}

/** A local photo picked in the editor, sent as a multipart file. */
export interface RepLocalImage { uri: string; name?: string; type?: string }

/** Text fields of the create / update call (see plugin stores/rep.php lmx_rep_save_product). */
export type RepProductFields = Partial<Record<
  'store_id' | 'name' | 'status' | 'description' | 'specs' | 'categories' | 'price' | 'sales_unit' | 'unit_pieces' | 'min_qty'
  | 'variants' | 'availability' | 'sourcing_days' | 'weight' | 'length' | 'width' | 'height' | 'purchase_cost' | 'purchase_currency' | 'image_ids',
  string | number>>;

function fileShape(f: RepLocalImage, i: number) {
  const name = f.name || f.uri.split('/').pop() || `product-${Date.now()}-${i}.jpg`;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = f.type || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg');
  return { uri: f.uri, name, type };
}

/**
 * Create (id = 0) or update a product as multipart: text fields + optional new main image
 * ("main", put first) + new gallery images ("files[]", appended after image_ids).
 * Empty strings ARE sent (they clear a field, e.g. price '' = price on request).
 */
async function saveProductForm(id: number, fields: RepProductFields, main?: RepLocalImage | null, files: RepLocalImage[] = []) {
  const token = await AsyncStorage.getItem('lmx_token');
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v !== undefined && v !== null) form.append(k, String(v)); });
  // @ts-ignore — React Native FormData file shape
  if (main) form.append('main', fileShape(main, 0));
  // @ts-ignore — React Native FormData file shape
  files.forEach((f, i) => form.append('files[]', fileShape(f, i + 1)));
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/rep/products${id ? `/${id}` : ''}`, {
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
    if (res.status === 413) throw new ApiError(t('Fichier trop volumineux pour le serveur.'), 413, 'api');
    throw new ApiError(t('Erreur serveur ({status}). Veuillez réessayer.', { status: res.status }), res.status, 'server');
  }
  if (!res.ok) throw new ApiError(data?.message || t('Une erreur est survenue. Veuillez réessayer.'), res.status, res.status === 404 ? 'notfound' : res.status >= 500 ? 'server' : 'api', data?.code);
  return data as { success: boolean; product: RepProduct };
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

/** Representative home: stores summary + counters (plugin stores/rep-overview.php). */
export interface RepOverview {
  name: string;
  stores: { id: number; name: string; country: string; code: string; active: boolean }[];
  counts: { published: number; new_requests: number; quotes_pending: number; orders_confirmed: number; orders_transit: number; orders_done: number };
}
export type RepOrderGroup = 'confirmed' | 'transit' | 'done';
export interface RepOrder {
  id: number; number: string; status: string; status_label: string; group: RepOrderGroup;
  items: { name: string; qty: number }[]; total: number; date: string | null;
  /** International shipping / import step (null for a local order). */
  intl: RepIntl | null;
}
export interface RepIntl {
  step: string; step_label: string;
  steps: { key: string; label: string; done: boolean; current: boolean }[];
  history: { step: string; label: string; at: string; by: string; note: string }[];
}

export const repApi = {
  me: () => get<RepMe>('/rep/me', true),
  overview: () => get<RepOverview>('/rep/overview', true),
  orders: (group?: RepOrderGroup) => get<{ orders: RepOrder[] }>(`/rep/orders${group ? `?group=${group}` : ''}`, true),
  /** Set the shipping / import step of an international order (customer + CS notified). */
  setIntlStep: (orderId: number, step: string, note: string) =>
    post<{ success: boolean; message: string; intl: RepIntl }>(`/intl-orders/${orderId}/step`, { step, note }, true),
  products: (storeId?: number) => get<{ products: RepProduct[] }>(`/rep/products${storeId ? `?store_id=${storeId}` : ''}`, true),
  /** Quick update: only the changed field is sent (status or price); the rest of the product is untouched. */
  updateProduct: (id: number, storeId: number, patch: { status?: RepProductStatus; price?: string }) =>
    post<{ success: boolean; product: RepProduct }>(`/rep/products/${id}`, { store_id: storeId, ...patch }, true),
  /** Full editor save: create when id is 0, update otherwise (multipart, with photos). */
  saveProduct: saveProductForm,
  cases: () => get<{ cases: RepCase[] }>('/rep/cases', true),
  /** Request detail for the representative: his own proposals only, customer anonymised. */
  get: (id: number) => get<RepCase & { role: string }>(`/cases/${id}`, true),
  /** The representative only has the internal channel (Customer Service ↔ representative). */
  messages: (id: number, after = 0) => get<{ messages: CaseMessage[] }>(`/cases/${id}/messages?channel=internal${after ? `&after=${after}` : ''}`, true),
  send: (id: number, body: string) => post<{ messages: CaseMessage[] }>(`/cases/${id}/messages`, { channel: 'internal', body }, true),
  proposal: (id: number, d: { lines: RepProposalLine[]; timing?: string; notes?: string }) =>
    post<RepCase>(`/rep/cases/${id}/proposal`, d, true),
};
