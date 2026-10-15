// event log (R-ORD-05): every time an order changes state we save an event with its own id.
// events are frozen and only get added, never edited, so the history stays correct.

import type { Role } from '../reg.ts';
import type { OrderStatus } from './order-states.ts';

export type OrderEvent = Readonly<{
  eventId: string;            // like "EVT-0007"
  orderId: number;
  restaurantId: string;
  from: OrderStatus | null;   // null when the order was just placed
  to: OrderStatus;
  actor: string;              // email of whoever did it
  role: Role;
  at: string;                 // time (ISO)
  reason?: string;            // only for rejections
}>;

export class EventLog {
  private events: OrderEvent[] = [];
  private nextNumber = 1;

  record(data: Omit<OrderEvent, 'eventId' | 'at'>): OrderEvent {
    const eventId = `EVT-${String(this.nextNumber++).padStart(4, '0')}`;
    const event: OrderEvent = Object.freeze({ eventId, at: new Date().toISOString(), ...data });
    this.events.push(event);
    return event;
  }

  all(): OrderEvent[] { return [...this.events]; }

  forOrder(orderId: number): OrderEvent[] {
    return this.events.filter(event => event.orderId === orderId);
  }

  clear(): void {
    this.events = [];
    this.nextNumber = 1;
  }
}
