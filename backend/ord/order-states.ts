// State pattern (pattern #3) for the order lifecycle, this is for R-ORD-04.
//
// every status is its own class and it only has the moves that are allowed from that status.
// anything else goes to the default in BaseOrderState which just throws an error.
// so you can't skip a step because there's no method that does it.
//
// placed -> accepted -> preparing -> ready   (ready -> picked_up is the courier part, not this phase)
// placed -> rejected                         (needs a reason, final)
// placed / accepted / preparing -> cancelled (final, who can cancel is checked in OrderService)

import type { Order } from './order.ts';

export type OrderStatus = 'placed' | 'accepted' | 'rejected' | 'preparing' | 'ready' | 'cancelled';

// error for anything ORD refuses (bad transition, no permission, sold out item etc.)
// the routes send the message back as { error } so it shows in the dashboard console
export class OrderError extends Error {}

export interface OrderState {
  readonly name: OrderStatus;
  readonly isFinal: boolean;
  accept(order: Order): void;
  reject(order: Order, reason: string): void;
  startPreparing(order: Order): void;
  markReady(order: Order): void;
  cancel(order: Order): void;
}

// by default every move is not allowed, each state below only overrides the ones it allows
abstract class BaseOrderState implements OrderState {
  abstract readonly name: OrderStatus;
  readonly isFinal: boolean = false;

  accept(order: Order): void { this.refuse(order, 'accepted'); }
  reject(order: Order, _reason: string): void { this.refuse(order, 'rejected'); }
  startPreparing(order: Order): void { this.refuse(order, 'preparing'); }
  markReady(order: Order): void { this.refuse(order, 'ready'); }
  cancel(order: Order): void { this.refuse(order, 'cancelled'); }

  protected refuse(order: Order, target: OrderStatus): never {
    if (this.isFinal) {
      throw new OrderError(`Order #${order.id} is '${this.name}', which is final. It cannot become '${target}'.`);
    }
    throw new OrderError(
      `Order #${order.id} is '${this.name}' and cannot become '${target}'. ` +
      `Lifecycle: placed -> accepted -> preparing -> ready, with no skipped steps (reject only while placed).`
    );
  }
}

class PlacedState extends BaseOrderState {
  readonly name = 'placed';
  accept(order: Order): void { order.changeState(OrderStates.accepted); }
  reject(order: Order, reason: string): void {
    order.rejectionReason = reason;
    order.changeState(OrderStates.rejected);
  }
  cancel(order: Order): void { order.changeState(OrderStates.cancelled); }
}

class AcceptedState extends BaseOrderState {
  readonly name = 'accepted';
  startPreparing(order: Order): void { order.changeState(OrderStates.preparing); }
  cancel(order: Order): void { order.changeState(OrderStates.cancelled); }
}

class PreparingState extends BaseOrderState {
  readonly name = 'preparing';
  markReady(order: Order): void { order.changeState(OrderStates.ready); }
  cancel(order: Order): void { order.changeState(OrderStates.cancelled); }
}

// last state we need for phase 2. when the courier part (DLV) gets added, pickUp() only goes here,
// so an order can't be picked up before it's ready
class ReadyState extends BaseOrderState {
  readonly name = 'ready';
}

class RejectedState extends BaseOrderState {
  readonly name = 'rejected';
  readonly isFinal = true;
}

class CancelledState extends BaseOrderState {
  readonly name = 'cancelled';
  readonly isFinal = true;
}

// the states don't store anything, so every order can share the same objects
export const OrderStates: Record<OrderStatus, OrderState> = {
  placed: new PlacedState(),
  accepted: new AcceptedState(),
  rejected: new RejectedState(),
  preparing: new PreparingState(),
  ready: new ReadyState(),
  cancelled: new CancelledState(),
};
