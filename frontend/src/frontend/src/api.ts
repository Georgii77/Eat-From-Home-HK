import type { LogEntry, MenuItem, Order, OrderStatus, User } from './types';

const API_BASE = 'http://localhost:3001/api';

type AddLog = (entry: LogEntry) => void;

function stamp(): string {
  return new Date().toLocaleTimeString();
}

export async function apiRequest<T>(
  path: string,
  method: string,
  token: string,
  addLog: AddLog,
  data?: unknown,
): Promise<T> {
  addLog({ time: stamp(), text: `${method} ${path}`, kind: 'command' });

  try {
    const response = await fetch(API_BASE + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });

    let result: unknown = null;
    const contentType = response.headers.get('content-type') ?? '';

    if (contentType.includes('application/json')) {
      result = await response.json();
    } else {
      const text = await response.text();
      result = text ? { message: text } : null;
    }

    if (!response.ok) {
      const maybeError = result as { error?: string; message?: string } | null;
      const message =
        maybeError?.error ||
        maybeError?.message ||
        `HTTP ${response.status}`;

      throw new Error(message);
    }

    addLog({
      time: stamp(),
      text: `${method} ${path} - OK`,
      kind: 'success',
    });

    return result as T;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown error';

    addLog({
      time: stamp(),
      text: `${method} ${path} - ERROR: ${message}`,
      kind: 'error',
    });

    throw error;
  }
}

export const regApi = {
  login: (
    email: string,
    password: string,
    addLog: AddLog,
  ) =>
    apiRequest<{ token: string; user: User }>(
      '/login',
      'POST',
      '',
      addLog,
      { email, password },
    ),

  register: (
    name: string,
    email: string,
    password: string,
    addLog: AddLog,
  ) =>
    apiRequest<User>(
      '/register',
      'POST',
      '',
      addLog,
      { name, email, password },
    ),

  updateProfile: (
    token: string,
    name: string,
    addLog: AddLog,
  ) =>
    apiRequest<User>(
      '/profile',
      'PUT',
      token,
      addLog,
      { name },
    ),

  logout: (
    token: string,
    addLog: AddLog,
  ) =>
    apiRequest<{ message: string }>(
      '/logout',
      'POST',
      token,
      addLog,
    ),
};

export const ordApi = {
  browseMenu: (
    token: string,
    addLog: AddLog,
  ) =>
    apiRequest<MenuItem[]>(
      '/menu',
      'GET',
      token,
      addLog,
    ),

  listOrders: (
    token: string,
    addLog: AddLog,
  ) =>
    apiRequest<Order[]>(
      '/orders',
      'GET',
      token,
      addLog,
    ),

  placeOrder: (
    token: string,
    item: MenuItem,
    addLog: AddLog,
  ) =>
    apiRequest<Order>(
      '/orders',
      'POST',
      token,
      addLog,
      {
        itemName: item.name,
        price: item.price,
        quantity: 1,
      },
    ),

  setOrderStatus: (
    token: string,
    orderId: string | number,
    status: OrderStatus,
    addLog: AddLog,
  ) =>
    apiRequest<Order>(
      `/orders/${orderId}/status`,
      'PUT',
      token,
      addLog,
      { status },
    ),
};
