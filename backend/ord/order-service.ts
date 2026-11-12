// OrderService is where all the order commands go through. for every command it:
// 1. checks if the user's role is allowed to do it
// 2. asks the order's current state to do the transition (State pattern, R-ORD-04)
// 3. keeps the preparation queue in arrival order (R-ORD-03)
// 4. saves the change in the event log with an event id (R-ORD-05)

import type { Role } from '../reg.ts';
import type { RestaurantCatalog, Restaurant } from './catalog.ts';
import { EventLog, type OrderEvent } from './event-log.ts';
import { Order, type OrderLine } from './order.ts';
import { OrderError, type OrderStatus } from './order-states.ts';
import { PreparationQueue } from './preparation-queue.ts';

// the logged in user, same as what REG puts in res.locals.user
export type Actor = { name?: string; email: string; role: Role };

// works with the dashboard body { itemName, price, quantity }
// or a bigger one { restaurantId, items: [{ itemId or name, quantity }] }
// we ignore the price the frontend sends, the price always comes from the menu
export type PlaceOrderInput = {
  restaurantId?: string;
  items?: Array<{ itemId?: string; name?: string; quantity?: number }>;
  itemName?: string;
  quantity?: number;
  price?: number;
};

// statuses you can send to PUT /api/orders/:id/status
const commandStatuses: OrderStatus[] = ['accepted', 'rejected', 'preparing', 'ready', 'cancelled'];

export class OrderService {
  private orders = new Map<number, Order>();
  private nextId = 1;

  constructor(
    private catalog: RestaurantCatalog,
    private queue = new PreparationQueue(),
    private events = new EventLog(),
  ) {}

  // ----- commands -----

  placeOrder(actor: Actor, input: PlaceOrderInput) {
    if (actor.role === 'operator') throw new OrderError('Operator accounts are administrative only and cannot place orders.');
    if (actor.role !== 'customer') throw new OrderError('Only customers can place orders.');

    const requested = Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : input.itemName ? [{ name: input.itemName, quantity: input.quantity ?? 1 }] : [];
    if (requested.length === 0) throw new OrderError('Choose at least one menu item to order.');

    let restaurant: Restaurant | undefined;
    const lines: OrderLine[] = [];
    for (const request of requested) {
      const quantity = request.quantity ?? 1;
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new OrderError('Quantity must be a whole number of at least 1.');
      }
      const key = request.itemId ?? request.name;
      if (typeof key !== 'string' || !key.trim()) throw new OrderError('Each order line needs a menu item id or name.');

      // look in the same restaurant first, if it's not there look everywhere so we can give a better error
      const found = this.catalog.findItem(input.restaurantId ?? restaurant?.id, key)
        ?? (restaurant && !input.restaurantId ? this.catalog.findItem(undefined, key) : undefined);
      if (!found) throw new OrderError(`Menu item '${key}' was not found.`);
      if (restaurant && found.restaurant.id !== restaurant.id) {
        throw new OrderError('An order can only contain items from one restaurant.');
      }
      restaurant = found.restaurant;

      // R-ORD-02: can't order from a paused/closed restaurant or order a sold out item
      if (restaurant.status !== 'open') {
        throw new OrderError(`${restaurant.name} is ${restaurant.status} and is not taking new orders.`);
      }
      if (found.item.status === 'sold_out') throw new OrderError(`${found.item.name} is sold out.`);

      lines.push({ itemId: found.item.id, name: found.item.name, price: found.item.price, quantity });
    }

    const order = new Order(this.nextId++, restaurant!.id, restaurant!.name, actor.email, lines);
    this.orders.set(order.id, order);
    this.record(order, actor, null);
    return this.view(order);
  }

  changeStatus(actor: Actor, orderId: number, status: unknown, reason?: unknown) {
    if (typeof status !== 'string' || !commandStatuses.includes(status as OrderStatus)) {
      throw new OrderError(`Unknown status '${String(status)}'. Use one of: ${commandStatuses.join(', ')}.`);
    }
    const target = status as OrderStatus;
    const order = this.findVisible(actor, orderId);
    this.checkCanChange(actor, order, target);

    const from = order.status;
    let rejectionReason: string | undefined;
    switch (target) {
      case 'accepted':
        order.accept();
        this.queue.enqueue(order); // accepted orders wait in the restaurant's queue
        break;
      case 'rejected':
        rejectionReason = (typeof reason === 'string' && reason.trim()) || 'Rejected by the restaurant.';
        order.reject(rejectionReason);
        break;
      case 'preparing': {
        // R-ORD-03: only the first order in the queue can start preparing
        const next = this.queue.next(order.restaurantId);
        if (order.status === 'accepted' && next && next.id !== order.id) {
          throw new OrderError(`Order #${order.id} must wait: order #${next.id} arrived first and must be prepared before it.`);
        }
        order.startPreparing();
        this.queue.remove(order);
        break;
      }
      case 'ready':
        order.markReady();
        break;
      case 'cancelled':
        order.cancel();
        this.queue.remove(order);
        break;
    }

    this.record(order, actor, from, rejectionReason);
    return this.view(order);
  }

  // ----- courier handoffs (phase 3, called by dlv/handoff-service.ts) -----
  // these are not in PUT /api/orders/:id/status on purpose: the handoff service first checks
  // that the courier is the one assigned to this order, then calls these

  // ready -> picked_up (the State pattern refuses it from any other state, R-ORD-04)
  confirmPickup(actor: Actor, orderId: number) {
    return this.courierTransition(actor, orderId, order => order.pickUp());
  }

  // picked_up -> delivered
  confirmDelivery(actor: Actor, orderId: number) {
    return this.courierTransition(actor, orderId, order => order.deliver());
  }

  refundDelivered(actor: Actor, orderId: number) {
    if (actor.role !== 'operator') throw new OrderError('Only operators can refund a delivered order.');
    const order = this.findOrder(orderId);
    if (order.status !== 'delivered') {
      throw new OrderError(`Order #${orderId} must be delivered before it can be refunded.`);
    }
    const from = order.status;
    order.refund();
    this.record(order, actor, from, 'Refunded by operator.');
    return this.view(order);
  }

  // operator reassigned the order to another courier (R-DLV-02). the order state doesn't change,
  // but we still save it in the event log so there's a record of who did it and why
  recordReassignment(actor: Actor, orderId: number, reason: string) {
    if (actor.role !== 'operator') throw new OrderError('Only operators can reassign an order.');
    const order = this.findOrder(orderId);
    return this.record(order, actor, order.status, reason);
  }

  // operator only: goes back to the starting state (no orders, empty queues, no events)
  reset(actor: Actor) {
    if (actor.role !== 'operator') throw new OrderError('Only operators can restore the initial state.');
    this.orders.clear();
    this.queue.clear();
    this.events.clear();
    this.nextId = 1;
    return { message: 'Orders, queues and events were reset.' };
  }

  // ----- reading stuff (for the dashboard) -----

  listOrders(actor: Actor) {
    return [...this.orders.values()].filter(order => this.canSee(actor, order)).map(order => this.view(order));
  }

  getOrder(actor: Actor, orderId: number) {
    const order = this.findVisible(actor, orderId);
    return { ...this.view(order), events: this.events.forOrder(order.id) };
  }

  getOrderEvents(actor: Actor, orderId: number): OrderEvent[] {
    return this.events.forOrder(this.findVisible(actor, orderId).id);
  }

  listEvents(actor: Actor): OrderEvent[] {
    return this.events.all().filter(event => {
      const order = this.orders.get(event.orderId);
      return order !== undefined && this.canSee(actor, order);
    });
  }

  // queue length + order states per restaurant (restaurant sees its own, operator sees all)
  queueSummary(actor: Actor) {
    let restaurants: Restaurant[];
    if (actor.role === 'operator') restaurants = this.catalog.listRestaurants();
    else if (actor.role === 'restaurant') {
      const own = this.catalog.findRestaurantByStaff(actor.email);
      restaurants = own ? [own] : [];
    } else throw new OrderError('Only restaurant staff and operators can view preparation queues.');

    return restaurants.map(restaurant => {
      const orders = [...this.orders.values()].filter(order => order.restaurantId === restaurant.id);
      const queued = this.queue.list(restaurant.id);
      return {
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        restaurantStatus: restaurant.status,
        queueLength: queued.length,
        queue: queued.map((order, index) => ({ position: index + 1, orderId: order.id, placedAt: order.placedAt })),
        preparing: orders.filter(order => order.status === 'preparing').map(order => order.id),
        ready: orders.filter(order => order.status === 'ready').map(order => order.id),
      };
    });
  }

  // ----- helpers -----

  private checkCanChange(actor: Actor, order: Order, target: OrderStatus): void {
    if (target === 'cancelled') {
      if (actor.role === 'operator') return;
      if (actor.role === 'customer') {
        if (order.status !== 'placed') throw new OrderError('Customers can only cancel an order while it is still placed.');
        return;
      }
      throw new OrderError('Only the customer (while the order is placed) or an operator can cancel an order.');
    }
    // accepted / rejected / preparing / ready can only be done by that restaurant's staff
    if (actor.role === 'operator') throw new OrderError('Operators cannot accept, reject or prepare orders. Only restaurant staff can.');
    if (actor.role !== 'restaurant') throw new OrderError(`Only restaurant staff can mark an order '${target}'.`);
    if (!this.isStaffOf(actor, order.restaurantId)) throw new OrderError('You can only manage orders of your own restaurant.');
  }

  private courierTransition(actor: Actor, orderId: number, move: (order: Order) => void) {
    if (actor.role !== 'courier') throw new OrderError('Only the assigned courier can confirm pickup or delivery.');
    const order = this.findOrder(orderId);
    const from = order.status;
    move(order);
    this.record(order, actor, from);
    return this.view(order);
  }

  private findOrder(orderId: number): Order {
    if (!Number.isInteger(orderId)) throw new OrderError('Order id must be a number.');
    const order = this.orders.get(orderId);
    if (!order) throw new OrderError(`Order #${orderId} was not found.`);
    return order;
  }

  // who can see an order: operator = all, customer = their own, restaurant = their restaurant's,
  // courier = orders waiting for pickup or on the way
  private canSee(actor: Actor, order: Order): boolean {
    switch (actor.role) {
      case 'operator': return true;
      case 'customer': return order.customerEmail === actor.email;
      case 'restaurant': return this.isStaffOf(actor, order.restaurantId);
      case 'courier': return order.status === 'ready' || order.status === 'picked_up';
    }
  }

  private isStaffOf(actor: Actor, restaurantId: string): boolean {
    return this.catalog.getRestaurant(restaurantId)?.staffEmails.includes(actor.email.toLowerCase()) ?? false;
  }

  // if you're not allowed to see an order we just say it doesn't exist
  private findVisible(actor: Actor, orderId: number): Order {
    if (!Number.isInteger(orderId)) throw new OrderError('Order id must be a number.');
    const order = this.orders.get(orderId);
    if (!order || !this.canSee(actor, order)) throw new OrderError(`Order #${orderId} was not found.`);
    return order;
  }

  private record(order: Order, actor: Actor, from: OrderStatus | null, reason?: string): OrderEvent {
    return this.events.record({
      orderId: order.id, restaurantId: order.restaurantId, from, to: order.status,
      actor: actor.email, role: actor.role, ...(reason ? { reason } : {}),
    });
  }

  // what we send to the dashboard (matches the Order type in member 6's types.ts)
  private view(order: Order) {
    const events = this.events.forOrder(order.id);
    return {
      id: order.id,
      status: order.status,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName,
      customerEmail: order.customerEmail,
      itemName: order.lines.map(line => line.name).join(', '),
      items: order.lines.map(line => ({ ...line })),
      total: order.total,
      placedAt: order.placedAt,
      updatedAt: order.updatedAt,
      queuePosition: this.queue.positionOf(order),
      lastEventId: events.at(-1)?.eventId ?? null,
      ...(order.rejectionReason ? { rejectionReason: order.rejectionReason } : {}),
    };
  }
}
