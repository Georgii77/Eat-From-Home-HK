// DLV handoffs (member 3, phase 3): the courier confirms pickup at the restaurant and delivery to the customer,
// and the operator can reassign a stalled order.
//
// every handoff changes two things that have to stay in sync:
//   - the ORDER (ORD):   ready -> picked_up -> delivered   (State pattern guards, event ids)
//   - the COURIER (DLV): assigned -> carrying -> idle
// so for each command we:
//   1. check the courier is the one assigned to this order (nothing is changed yet)
//   2. do the ORD transition (if the order state doesn't allow it, it throws and nothing changed)
//   3. update the courier in DLV
// that way an order can never be picked_up while the courier is still "assigned", or the other way around.

import type { Actor, OrderService } from '../ord/order-service.ts';
import type { OrderLine } from '../ord/order.ts';
import { DlvError, type CourierView, type DispatchService } from './dispatch-service.ts';

// sent to PRC after a delivery so it can compute the charge, the summary and the ledger entry (R-PRC-01..03)
export type DeliveredOrderEvent = {
  orderId: number;
  restaurantId: string;
  customerEmail: string;
  courierId: number;
  items: OrderLine[];
  deliveredAt: string;
  eventId: string; // the ORD event id of the picked_up -> delivered transition (R-ORD-05)
};

export type DeliveredHandler = (event: DeliveredOrderEvent) => void;

export class HandoffService {
  private deliveredHandlers: DeliveredHandler[] = [];

  constructor(private orders: OrderService, private dispatch: DispatchService) {}

  // PRC subscribes here, so the delivery code doesn't need to know anything about pricing
  onDelivered(handler: DeliveredHandler): void {
    this.deliveredHandlers.push(handler);
  }

  // order: ready -> picked_up, courier: assigned -> carrying
  confirmPickup(actor: Actor, orderId: number) {
    const courier = this.dispatch.getCourier(actor); // also checks the user is a configured courier
    if (courier.activeOrderId !== orderId) {
      throw new DlvError(`Order #${orderId} is not assigned to you. Accept the offer first.`);
    }
    if (courier.state !== 'assigned') {
      throw new DlvError(`You already picked up order #${orderId}.`);
    }
    const order = this.orders.confirmPickup(actor, orderId);
    return { order, courier: this.dispatch.startCarrying(actor, orderId) };
  }

  // order: picked_up -> delivered, courier: carrying -> idle (DLV then retries the dispatch queue, R-DLV-04)
  confirmDelivery(actor: Actor, orderId: number) {
    const courier = this.dispatch.getCourier(actor);
    if (courier.activeOrderId !== orderId) {
      throw new DlvError(`Order #${orderId} is not assigned to you.`);
    }
    if (courier.state !== 'carrying') {
      throw new DlvError(`Confirm pickup of order #${orderId} before confirming delivery.`);
    }
    const order = this.orders.confirmDelivery(actor, orderId);
    const updatedCourier: CourierView = this.dispatch.completeDelivery(actor, orderId);

    const event: DeliveredOrderEvent = {
      orderId: order.id,
      restaurantId: order.restaurantId,
      customerEmail: order.customerEmail,
      courierId: courier.id,
      items: order.items,
      deliveredAt: order.updatedAt,
      eventId: order.lastEventId ?? '',
    };
    for (const handler of this.deliveredHandlers) handler(event);
    return { order, courier: updatedCourier };
  }

  // R-DLV-02: only an operator can take an accepted order away from a stalled courier (before pickup)
  reassign(actor: Actor, orderId: number) {
    const result = this.dispatch.reassign(actor, orderId);
    const reason = result.offeredTo === null
      ? `Reassigned by operator from courier #${result.previousCourierId}, waiting in the dispatch queue.`
      : `Reassigned by operator from courier #${result.previousCourierId}, offered to courier #${result.offeredTo}.`;
    const event = this.orders.recordReassignment(actor, orderId, reason);
    return { ...result, eventId: event.eventId, reason };
  }
}
