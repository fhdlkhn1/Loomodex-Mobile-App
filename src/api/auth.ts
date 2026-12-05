import { post, get } from './client';

export interface User {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  username: string;
  phone: string;
  roles: string[];
  avatar: string;
  /** True when the user uploaded their own photo (otherwise `avatar` is a generic default). */
  has_avatar?: boolean;
  wallet: number;
  store: null | {
    name: string;
    logo: string | null;
    banner: string | null;
    slug: string;
  };
  /** Seller application that is not a store yet (null for stores and plain customers). */
  store_application?: null | {
    status: 'pending' | 'rejected';
    store_name: string;
    submitted_at: string | null;
    reason: string | null;
  };
}

export interface AuthResponse {
  token: string;
  user: User;
}

export const authApi = {
  login: (email: string, password: string) =>
    post<AuthResponse & { must_change_password?: boolean }>('/auth/login', { email, password }),

  register: (data: {
    email: string;
    password: string;
    first_name: string;
    last_name: string;
    phone: string;
    address?: string;
  }) => post<AuthResponse>('/auth/register', data),

  me: () => get<User>('/auth/me', true),

  refresh: () => post<AuthResponse>('/auth/refresh', {}, true),

  claimOrder: (order_id: number, password: string, email?: string, order_key?: string) =>
    post<AuthResponse>('/auth/claim-order', { order_id, password, email, order_key }),

  forgotPassword: (email: string) =>
    post<{ message: string }>('/auth/forgot-password', { email }),

  resetPassword: (email: string, code: string, password: string) =>
    post<{ message: string }>('/auth/reset-password', { email, code, password }),
};
