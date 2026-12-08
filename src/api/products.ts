import { get, post } from './client';
import { postForm } from './finance';

/** Store operating modes: A direct purchase · B quotation then online order · C quotation / appointment. */
export type StoreMode = 'direct' | 'quote_order' | 'quote_appointment';
export interface StoreInfo {
  id: number;
  name: string;
  mode: StoreMode;
  status: 'active' | 'draft' | 'suspended';
  price_display: 'price' | 'indicative' | 'on_request';
  price_note: string;
}
export interface OfferStore {
  id: number;
  name: string;
  slug: string;
  url: string;
  description: string;
  excerpt: string;
  logo: string | null;
  banner: string | null;
  country: string;
  city: string;
  mode: StoreMode;
  price_display: 'price' | 'indicative' | 'on_request';
  price_note: string;
  product_count: number;
  categories?: { id: number; name: string; slug: string }[];
  appointment_locations?: string[];
  /** Readable summary of the business hours (server language), or the old free text. */
  opening_hours?: string;
  /** Structured weekly hours (null when not configured) — appointments outside them are refused. */
  hours?: Record<string, { closed: boolean; slots: [string, string][] }> | null;
  /** Exceptional closures (Y-m-d), sorted by date. */
  closures?: StoreClosure[];
}
export interface StoreClosure { date: string; label?: string }

export interface StoreCase { id: number; ref: string; status: string; status_label: string }

export interface QuoteLine { product_id: number | null; name: string; qty: number; unit_price: number; subtotal: number }
export interface StoreQuote {
  id: number; case_id: number; kind: 'quote' | 'proposal'; version: number; lines: QuoteLine[];
  delivery_fee: number; total: number; currency: string; valid_until: string | null; timing: string; notes: string;
  status: 'sent' | 'accepted' | 'declined' | 'confirmed' | 'superseded' | 'ordered' | 'submitted' | 'reviewed';
  status_label: string; can_order: boolean; order_id: number | null; store_mode: StoreMode | null; answer_note?: string;
}
export interface StoreCaseDetail extends StoreCase {
  type: 'price_request' | 'find_product' | 'appointment';
  store: { id: number; name: string; mode: StoreMode } | null;
  product: { id: number; name: string; image: string | null } | null;
  item_name: string; description: string; qty: number; fulfillment: string; city: string; neighborhood: string;
  comment: string; order_id: number | null; created_at: string; quotes?: StoreQuote[];
  photo?: string | null; variation?: string; link?: string;
  /** Unread messages: a number for the customer, per channel for Customer Service. */
  unread?: number | { customer: number; internal: number };
  appointments?: StoreAppointment[]; appointment_locations?: string[]; opening_hours?: string;
  hours?: OfferStore['hours']; closures?: StoreClosure[];
}
export interface StoreAppointment {
  id: number; case_id: number; location: string; preferred: string; slot: string | null;
  status: 'requested' | 'confirmed' | 'cancelled' | 'attended' | 'no_show'; status_label: string; note: string;
}
export interface CaseMessage { id: number; mine: boolean; author: string; author_role: string; body: string; attachment: string | null; at: string }

export const casesApi = {
  mine: () => get<{ cases: StoreCaseDetail[] }>('/cases/mine', true),
  get: (id: number) => get<StoreCaseDetail>(`/cases/${id}`, true),
  /** after = last message id already shown → only newer messages (live chat polling). */
  messages: (id: number, after = 0) => get<{ messages: CaseMessage[] }>(`/cases/${id}/messages${after ? `?after=${after}` : ''}`, true),
  send: (id: number, body: string) => post<{ messages: CaseMessage[] }>(`/cases/${id}/messages`, { body }, true),
  answer: (quoteId: number, decision: 'accept' | 'decline', note?: string) => post<StoreCaseDetail>(`/quotes/${quoteId}/answer`, { decision, note }, true),
  /** Mode C: on an existing request (case_id) or directly from a product / store. */
  appointment: (d: { case_id?: number; product_id?: number; store_id?: number; location?: string; date: string; time?: string; comment?: string }) =>
    post<{ success: boolean; case: StoreCase }>('/appointments', d, true),
};

export const storesApi = {
  /** "Request my total price" (product_id) or "Find a product" (store_id). Logged-in customers. */
  request: (fields: Record<string, string | number | undefined>, photo?: { uri: string; name?: string; type?: string }) =>
    postForm<{ success: boolean; case: StoreCase }>('/cases', fields, photo),
  list: () => get<{ stores: OfferStore[] }>('/stores'),
  get: (id: number) => get<OfferStore>(`/stores/${id}`),
  products: (id: number, q: { search?: string; category?: number; orderby?: string; page?: number } = {}) => {
    const p: string[] = ['per_page=24'];
    if (q.search) p.push(`search=${encodeURIComponent(q.search)}`);
    if (q.category) p.push(`category=${q.category}`);
    if (q.orderby) p.push(`orderby=${q.orderby}`);
    if (q.page) p.push(`page=${q.page}`);
    return get<{ products: Product[]; total: number; pages: number }>(`/stores/${id}/products?${p.join('&')}`);
  },
};

export interface Product {
  id: number;
  name: string;
  slug: string;
  /** Website page of the product (single-product endpoint only) — used by Share. */
  permalink?: string;
  price: number;
  regular_price: number;
  sale_price: number | null;
  off: number;
  currency: string;
  in_stock: boolean;
  rating: number;
  reviews: number;
  seller_id: number;
  seller: string;
  categories: number[];
  category_name?: string;
  image: string | null;
  images: string[];
  image_ids: number[];
  short_desc: string;
  description: string;
  sold: number;
  tags: string[];
  attributes: { name: string; values: string[] }[];
  /** Shipped from the USA — longer delivery, shown only in the USA Store. */
  is_usa: boolean;
  /** e.g. "10–14 jours ouvrables". Null for local products. */
  delivery_estimate: string | null;
  related?: Product[];
  /** Seller's area for the card, e.g. "Ratoma · Kipé". */
  seller_area?: string;
  /** False for products of a store in quotation mode (Nos offres B/C): no Add to Cart / Buy Now. */
  purchasable?: boolean;
  /** Configurable store ("Nos offres") the product belongs to; null for the main catalog. */
  store?: StoreInfo | null;
  /** Product video: an uploaded MP4 URL or a YouTube/Vimeo link. Null when none. */
  video?: string | null;
  /** Bulky parcel: adds the admin's bulky surcharge to delivery. */
  bulky?: boolean;
  type?: string;
  variation_attributes?: { key: string; label: string; options: string[] }[];
  variations?: { id: number; attributes: Record<string, string>; price: number; in_stock: boolean; image: string | null }[];
}

export interface ProductsResponse {
  products: Product[];
  total: number;
  page: number;
  per_page: number;
}

export interface ProductTabs {
  description: string;
  reviews: {
    count: number;
    average: number;
    items: { author: string; rating: number; content: string; date: string }[];
  };
  store: {
    id: number;
    name: string;
    policies: { shipping: string; refund: string; exchange: string };
  };
  more_offers: { product_id: number; store: string; price: number; in_stock: boolean }[];
  inquiries: { question: string; reply: string; customer: string; date: string }[];
}

/** One homepage banner, managed by the admin in wp-admin → Loomodex → Homepage Banners. */
export interface HomeBanner {
  image: string;
  title: string;
  /** Print the title on the slide (admin option for plain photos). Off → title is the accessibility label only. */
  show_title?: boolean;
  /** Where a tap goes: nothing, a product (id), a category (id) or an external/website URL. */
  link_type: 'none' | 'product' | 'category' | 'url' | 'store';
  link_value: string;
  /** Resolved website URL for the link (fallback for any link type). */
  url: string;
}

export const productsApi = {
  /** Up to 5 admin-managed homepage banners (empty array → app shows its built-in banner). */
  banners: () => get<{ banners: HomeBanner[] }>('/banners'),

  list: (params: {
    page?: number;
    per_page?: number;
    category?: string;
    orderby?: string;
    order?: string;
    on_sale?: boolean;
    min_price?: number;
    max_price?: number;
    /** 1 = local products only (no Autres Stores products) — used by the home. */
    local?: 0 | 1;
  } = {}) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined) q.set(k, String(v));
    });
    return get<ProductsResponse>(`/products?${q}`);
  },

  /**
   * Products imported from the USA. Deliberately its own endpoint: imported goods are
   * excluded from every other list so the local Guinea catalogue stays unmixed.
   */
  usaStore: (params: { page?: number; per_page?: number; orderby?: string } = {}) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined) q.set(k, String(v)); });
    return get<ProductsResponse & { delivery_estimate: string }>(`/products/usa-store?${q}`);
  },

  get: (id: number) => get<Product>(`/products/${id}`),

  tabs: (id: number) => get<ProductTabs>(`/products/${id}/tabs`),

  postReview: (id: number, rating: number, content: string) =>
    post<{ success: boolean; message: string }>(`/products/${id}/reviews`, { rating, content }, true),

  search: (q: string) => get<ProductsResponse>(`/products/search?q=${encodeURIComponent(q)}`),

  flashDeals: () => get<{ products: Product[] }>('/products/flash-deals'),

  newArrivals: () => get<{ products: Product[] }>('/products/new-arrivals'),

  trending: () => get<{ products: Product[] }>('/products/trending'),

  featured: () => get<{ products: Product[] }>('/products/featured'),
};
