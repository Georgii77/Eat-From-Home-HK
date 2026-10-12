export type Role = 'customer' | 'restaurant' | 'courier' | 'operator';

export type User = {
  name: string;
  email: string;
  role: Role;
};

export type MenuItem = {
  id?: string | number;
  name: string;
  price: number;
};

export type OrderStatus =
  | 'placed'
  | 'accepted'
  | 'rejected'
  | 'preparing'
  | 'ready';

export type Order = {
  id: string | number;
  status: OrderStatus;
  itemName?: string;
  items?: Array<{
    name?: string;
    quantity?: number;
  }>;
};

export type LogEntry = {
  time: string;
  text: string;
  kind: 'command' | 'success' | 'error' | 'info';
};
