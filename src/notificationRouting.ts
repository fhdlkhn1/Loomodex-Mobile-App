import { get } from './api/client';
import { Order } from './api/orders';
import { driverApi, DeliveryOrder } from './api/delivery';
import { AppRole, appRoleFor, normalizeRole } from './roles';

/** Payload carried by an in-app notification row and by the push (content.data). */
export type NotificationData = {
  type?: string;
  order_id?: number | string;
  role?: string;
  [k: string]: any;
} | null | undefined;

type Nav = { navigate: (name: string, params?: object) => void };

function orderIdOf(data: NotificationData): number | null {
  const n = Number(data?.order_id);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The store's order screen needs the full order object (it does not fetch by id). */
async function findVendorOrder(id: number): Promise<Order | null> {
  try {
    const r = await get<{ orders: Order[] }>('/vendor/orders', true);
    return (r.orders ?? []).find(o => o.id === id) ?? null;
  } catch {
    return null;
  }
}

/** Same for the driver: look through active, delivered and failed deliveries. */
async function findDriverOrder(id: number): Promise<DeliveryOrder | null> {
  for (const status of [undefined, 'history', 'failed']) {
    try {
      const r = await driverApi.orders(status);
      const hit = (r.orders ?? []).find(o => o.id === id);
      if (hit) return hit;
    } catch {}
  }
  return null;
}

/**
 * Open the screen a notification is about, for the recipient's role
 * (data.role from the server, else the signed-in user's role):
 *   customer  → OrderDetails {orderId}            (OrdersList without an order)
 *   store     → VendorOrder {order}               (VendorOrders when not found)
 *   support   → CS
 *   logistics → LogisticsIncidents for incident_*, else Logistics
 *   partner   → PartnerIncidents for incident_*, PartnerLedger for remittance_*, else Partner
 *   driver    → DriverOrder {order}               (Driver when unassigned / not found)
 *   rep       → RepRequest {caseId}               (RepRequests without a request)
 *   accountant → AccountantDeposits
 *   promoter (field agent / influencer) → Finance (code card + earnings)
 */
export async function openNotificationTarget(nav: Nav, data: NotificationData, userRoles?: string[]): Promise<void> {
  // Push payloads (content.data) carry the notification's data without its `type` (only the
  // inbox row has it), so infer it from the fields each kind of notice sends.
  const type = String(data?.type ?? (
    data?.case_id ? 'store_case'
    : (data?.screen === 'Finance' || data?.screen === 'Accountant') ? 'finance'
    : ''));
  let role: AppRole = normalizeRole(data?.role) ?? appRoleFor(userRoles);
  // Admins only get the in-app "new order" notice — it is about the CS review queue.
  if (!data?.role && role === 'customer' && userRoles?.includes('administrator')
      && (type === 'new_order' || type === 'order_placed')) {
    role = 'support';
  }
  const orderId = orderIdOf(data);
  const isIncident = type.startsWith('incident');

  // Accountant notices (deposit to verify, payment confirmed / disputed, plan request): the deposits desk.
  if (data?.role === 'accountant' || (type === 'finance' && role === 'accountant' && !data?.role)) { nav.navigate('AccountantDeposits'); return; }
  // Deposits verified, payments recorded / settled: every beneficiary role opens "Mes finances".
  if (type === 'finance') { nav.navigate('Finance'); return; }
  // Store requests / quotations (created, messages, proposals, quotations, appointments): the customer
  // opens his request, Customer Service the CS request screen, the store representative his request.
  if (type === 'store_case') {
    const caseId = Number(data?.case_id);
    if (data?.role === 'rep' || role === 'rep') { nav.navigate(caseId ? 'RepRequest' : 'RepRequests', caseId ? { caseId } : undefined); return; }
    if (!caseId) { nav.navigate('Notifications'); return; }
    if (role === 'support') { nav.navigate('CsRequest', { caseId }); return; }
    if (role === 'customer' || data?.role === 'customer' || data?.screen === 'MyRequest') { nav.navigate('MyRequest', { caseId }); return; }
  }

  switch (role) {
    case 'customer':
      if (orderId) nav.navigate('OrderDetails', { orderId });
      else nav.navigate('OrdersList');
      return;

    case 'vendor': {
      const order = orderId ? await findVendorOrder(orderId) : null;
      if (order) nav.navigate('VendorOrder', { order });
      else nav.navigate('VendorOrders');
      return;
    }

    case 'support':
      nav.navigate('CS');
      return;

    case 'logistics':
      nav.navigate(isIncident ? 'LogisticsIncidents' : 'Logistics');
      return;

    case 'partner':
      if (isIncident) nav.navigate('PartnerIncidents');
      else if (type.startsWith('remittance')) nav.navigate('PartnerLedger');
      else nav.navigate('Partner');
      return;

    case 'rep':
      nav.navigate(type === 'store_order' || data?.screen === 'RepOrders' ? 'RepOrders' : 'RepRequests');
      return;

    case 'accountant':
      nav.navigate('AccountantDeposits');
      return;

    case 'promoter':
      nav.navigate('Finance');
      return;

    case 'driver': {
      const gone = type === 'driver_unassigned' || type === 'partner_transferred_away';
      const order = orderId && !gone ? await findDriverOrder(orderId) : null;
      if (order) nav.navigate('DriverOrder', { order });
      else nav.navigate('Driver');
      return;
    }
  }
}
