import { readFileSync } from 'node:fs';
import type { Actor } from '../ord/order-service.ts';
import type { OrderStatus } from '../ord/order-states.ts';
import type { RestaurantCatalog, Position } from '../restaurant.ts';
import { todo } from 'node:test';


export type CourierState = 'offline' | 'idle' | 'assigned' | 'carrying';  

// each configuration record basically identifies a courier and their fixed lat/lng position
export type CourierSeed = {
  id: number;
  email: string;
  position: Position;
};

export type ReadyOrderEvent = {
  orderId: number;
  restaurantId: string;
  status: OrderStatus;
};

// this is basically what a courier needs to see before deciding whether to accept an offer
export type CourierOffer = {
  orderId: number;
  restaurantId: string;
  offeredAt: string;
};

type PendingOrder = {
  orderId: number;
  restaurantId: string;
  readyAt: string;
};

// essentially runtime-only courier fields track the single offer/assignment they may hold
type CourierRecord = CourierSeed & {
  email: string;
  state: CourierState;
  activeOrderId: number | null;
  offeredOrderId: number | null;
};

export type CourierView = {
  id: number;
  email: string;
  state: CourierState;
  position: Position;
  activeOrderId: number | null;
  activeDistance: string | null;
  offer: (CourierOffer & { distance: string | null }) | null;
};

export class DlvError extends Error {}

export function isValidPosition(position: Position | undefined): position is Position {
  return !!position
    && Number.isFinite(position.lat) && Math.abs(position.lat) <= 90
    && Number.isFinite(position.lng) && Math.abs(position.lng) <= 180;
}

// haversine distance in km: a degree of longitude is shorter than a degree of latitude away from the equator, so plain x/y maths would pick the wrong courier
function distanceKm(a: Position, b: Position): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// this is the observer contract: subscribers react when a courier becomes dispatch-eligible
export interface CourierAvailabilityObserver {
  onCourierIdle(courierId: number): void;
}

// the queue holds ready orders until a courier accepts them. Also declined orders remain available.
class DispatchQueue {
  // the queuue order is insertion/ready order, so retry dispatch follows the arrival order
  private orders: PendingOrder[] = [];

  // we wanna prevent duplicate queue entries when readiness (ready status)is reported more than once.
  enqueue(order: PendingOrder): void {
    if (!this.orders.some(pending => pending.orderId === order.orderId)) {
      this.orders.push(order);
    }
  }

  // this is to remove an order only after acceptance or a later lifecycle action completes it
  remove(orderId: number): void {
    this.orders = this.orders.filter(order => order.orderId !== orderId);
  }

  list(): PendingOrder[] {
    return this.orders.map(order => ({ ...order }));
  }

  // a reassigned order was waiting before everything else in the queue, so it goes back to the front
  requeueFirst(order: PendingOrder): void {
    this.remove(order.orderId);
    this.orders.unshift(order);
  }
}

// this owwns courier states and notifies observers when a courier becomes idle
class CourierRegistry {
  private couriers: CourierRecord[];
  private observers = new Set<CourierAvailabilityObserver>();

  constructor(seeds: CourierSeed[]) {
    const ids = new Set<number>();
    const emails = new Set<string>();
    this.couriers = seeds.map(seed => {
      const email = seed.email.trim().toLowerCase();
      if (!Number.isInteger(seed.id) || seed.id < 1 || !email || ids.has(seed.id) || emails.has(email)) {
        throw new DlvError('Courier configuration must have unique positive ids and emails.');
      }
      // this is to reject bad coordinates at startup rather than silently choosing a wrong courierr
      if (!isValidPosition(seed.position)) {
        throw new DlvError(`Courier ${seed.id} must have a valid lat/lng position.`);
      }
      ids.add(seed.id);
      emails.add(email);
      return {
        ...seed,
        email,
        position: { ...seed.position },
        state: 'offline',
        activeOrderId: null,
        offeredOrderId: null,
      };
    });
  }

  subscribe(observer: CourierAvailabilityObserver): () => void {
    this.observers.add(observer);
    return () => this.observers.delete(observer);
  }

  all(): CourierRecord[] {
    return this.couriers;
  }

  findByEmail(email: string): CourierRecord | undefined {
    const normalized = email.trim().toLowerCase();
    return this.couriers.find(courier => courier.email === normalized);
  }

  findById(id: number): CourierRecord | undefined {
    return this.couriers.find(courier => courier.id === id);
  }

  add(email: string, position: Position): CourierRecord {
    const normalized = email.trim().toLowerCase();
    const found = this.findByEmail(normalized);
    if (found) return found;
    const id = this.couriers.reduce((max, courier) => Math.max(max, courier.id), 0) + 1;
    const courier: CourierRecord = {
      id,
      email: normalized,
      position: { ...position },
      state: 'offline',
      activeOrderId: null,
      offeredOrderId: null,
    };
    this.couriers.push(courier);
    return courier;
  }

  // elligible means only idle couriers without an outstanding offer may receive another offer
  eligible(): CourierRecord[] {
    return this.couriers.filter(courier =>
      courier.state === 'idle' && courier.offeredOrderId === null
    );
  }

  // going on duty makes the courier eligible and immediately retries queued orders
  goOnDuty(courier: CourierRecord): void {
    if (courier.state !== 'offline') return;
    courier.state = 'idle';
    for (const observer of this.observers) observer.onCourierIdle(courier.id);
  }

  goOffDuty(courier: CourierRecord): void {
    if (courier.state === 'offline') return;
    if (courier.state !== 'idle' || courier.activeOrderId !== null) {
      throw new DlvError('A courier with an accepted or picked-up order cannot go offline.');
    }
    // only an unassigned idle courier can safely leave the pool
    courier.state = 'offline';
  }

  offer(courier: CourierRecord, orderId: number): void {
    if (courier.state !== 'idle' || courier.offeredOrderId !== null) {
      throw new DlvError('Courier is not available for another offer.');
    }
    courier.offeredOrderId = orderId;
  }

  // the acceptance turns a temporary offer into the courier's sole active assignment.
  accept(courier: CourierRecord, orderId: number): void {
    if (courier.state !== 'idle' || courier.offeredOrderId !== orderId) {
      throw new DlvError('This order is not offered to this courier.');
    }
    courier.offeredOrderId = null;
    courier.activeOrderId = orderId;
    courier.state = 'assigned';
  }

  // declining basically ends the offer and takes the courier offline
  decline(courier: CourierRecord, orderId: number): void {
    if (courier.state !== 'idle' || courier.offeredOrderId !== orderId) {
      throw new DlvError('This order is not offered to this courier.');
    }
    courier.offeredOrderId = null;
  }


 

  // called by the handoff service only after the ORD pickup transition (ready -> picked_up) succeeds
  startCarrying(courier: CourierRecord, orderId: number): void {
    if (courier.state !== 'assigned' || courier.activeOrderId !== orderId) {
      throw new DlvError('Courier must accept this order before picking it up.');
    }
    // mark carrying only for the accepted assignment
    courier.state = 'carrying';
  }

  // for delivery completion: clear assignment and notify retry observers
  completeDelivery(courier: CourierRecord, orderId: number): void {
    if (courier.state !== 'carrying' || courier.activeOrderId !== orderId) {
      throw new DlvError('Courier must be carrying this order before completing delivery.');
    }
    courier.activeOrderId = null;
    courier.state = 'idle';
    for (const observer of this.observers) observer.onCourierIdle(courier.id);
  }



  // operator reassignment (R-DLV-02): the stalled courier loses the order and is taken off duty,
  // so the dispatch rule doesn't just give the same order back to them
  release(courier: CourierRecord, orderId: number): void {
    if (courier.activeOrderId !== orderId) {
      throw new DlvError('This order is not assigned to this courier.');
    }
    if (courier.state === 'carrying') {
      throw new DlvError('The courier already picked up this order, so it cannot be reassigned.');
    }
    courier.activeOrderId = null;
    courier.state = 'offline';
  }

  // this is torestore all configured couriers to the initial offline state
  reset(): void {
    for (const courier of this.couriers) {
      courier.state = 'offline';
      courier.activeOrderId = null;
      courier.offeredOrderId = null;
    }
  }

  view(courier: CourierRecord, offer: CourierView['offer'], activeDistance: string | null = null): CourierView {
    return {
      id: courier.id,
      email: courier.email,
      state: courier.state,
      position: { ...courier.position },
      activeOrderId: courier.activeOrderId,
      activeDistance,
      offer,
    };
  }
}

// thius coordinates the queue, courier registry, deterministic rule, and offer lifecycle
export class DispatchService implements CourierAvailabilityObserver {
  private couriers: CourierRegistry;
  private queue = new DispatchQueue();
  private readyOrders = new Map<number, PendingOrder>();
  private offers = new Map<number, CourierOffer & { courierId: number }>();
  private assignments = new Map<number, number>();
  private declined = new Map<number, Set<number>>();

  constructor(
    courierSeeds: CourierSeed[],
    private restaurantPosition: (restaurantId: string) => Position | undefined,
  ) {
    this.couriers = new CourierRegistry(courierSeeds);
    this.couriers.subscribe(this);
  }

  onCourierIdle(_courierId: number): void {
    this.dispatchQueuedOrders();
  }

  orderReady(event: ReadyOrderEvent): void {
    if (event.status !== 'ready') {
      throw new DlvError('Only ready orders can enter courier dispatch.');
    }
    if (!Number.isInteger(event.orderId) || event.orderId < 1 || !event.restaurantId) {
      throw new DlvError('A ready order needs a valid order id and restaurant.');
    }
    if (this.readyOrders.has(event.orderId) || this.assignments.has(event.orderId)) return;

    const position = this.restaurantPosition(event.restaurantId);
    if (!isValidPosition(position)) {
      throw new DlvError(`Restaurant '${event.restaurantId}' has no valid lat/lng position.`);
    }

    const pending: PendingOrder = {
      orderId: event.orderId,
      restaurantId: event.restaurantId,
      readyAt: new Date().toISOString(),
    };
    // this is to record the ready order before attempting dispatch so it remains queued if none qualify
    this.readyOrders.set(event.orderId, pending);
    this.queue.enqueue(pending);
    this.dispatchQueuedOrders();
  }

  // this is a toggle for the caller's duty. False also allows explicitly declining their own offer
  setDuty(actor: Actor, onDuty: unknown): CourierView {
    if (typeof onDuty !== 'boolean') throw new DlvError('onDuty must be true or false.');
    const courier = this.requireCourier(actor);
    if (onDuty) {
      this.couriers.goOnDuty(courier);
    } else {
      const orderId = courier.offeredOrderId;
      if (orderId !== null) {
        this.couriers.decline(courier, orderId);
        this.offers.delete(orderId);
      }
      this.couriers.goOffDuty(courier);
      if (orderId !== null) this.dispatchQueuedOrders();
    }
    return this.getCourier(actor);
  }

  // return the authenticated courier's state and current offer if present.
  getCourier(actor: Actor): CourierView {
    const courier = this.requireCourier(actor);
    const offer = courier.offeredOrderId === null ? null : this.offers.get(courier.offeredOrderId) ?? null;
    const active = courier.activeOrderId === null ? undefined : this.readyOrders.get(courier.activeOrderId);
    return this.couriers.view(courier, offer ? {
      orderId: offer.orderId,
      restaurantId: offer.restaurantId,
      offeredAt: offer.offeredAt,
      distance: this.distanceTo(courier, offer.restaurantId),
    } : null, active ? this.distanceTo(courier, active.restaurantId) : null);
  }

  // this binds an accepted offer to its courier and remove it from the waiting queue.
  acceptOffer(actor: Actor, orderId: number): CourierView {
    const courier = this.requireCourier(actor);
    const offer = this.offers.get(orderId);
    if (!offer || offer.courierId !== courier.id) {
      throw new DlvError('This order is not offered to this courier.');
    }
    this.couriers.accept(courier, orderId);
    this.offers.delete(orderId);
    this.declined.delete(orderId);
    this.queue.remove(orderId);
    this.assignments.set(orderId, courier.id);
    this.dispatchQueuedOrders();
    return this.getCourier(actor);
  }

  // this is to release a declined order for another courier and retry immediately.
  declineOffer(actor: Actor, orderId: number): CourierView {
    const courier = this.requireCourier(actor);
    const offer = this.offers.get(orderId);
    if (!offer || offer.courierId !== courier.id) {
      throw new DlvError('This order is not offered to this courier.');
    }
    this.couriers.decline(courier, orderId);
    this.offers.delete(orderId);
    const skipped = this.declined.get(orderId) ?? new Set<number>();
    skipped.add(courier.id);
    this.declined.set(orderId, skipped);
    this.dispatchQueuedOrders();
    return this.getCourier(actor);
  }

  // the dashboard map needs every courier's position and duty state, so this is operator-only like the dispatch queue
  listCouriers(actor: Actor): CourierView[] {
    if (actor.role !== 'operator') throw new DlvError('Only operators can view all couriers.');
    return this.couriers.all().map(courier => this.couriers.view(courier, null));
  }

  // this is to keep dispatch visibility operator-scoped; couriers only see their own offer.
  listQueuedOrders(actor: Actor) {
    if (actor.role !== 'operator') throw new DlvError('Only operators can view the dispatch queue.');
    return this.queue.list()
      .filter(order => !this.offers.has(order.orderId))
      .map(order => ({ ...order }));
  }

  // this restores courier and dispatch state together; the caller must be an operator.
  reset(actor: Actor): void {
    if (actor.role !== 'operator') throw new DlvError('Only operators can reset courier dispatch.');
    this.couriers.reset();
    this.queue = new DispatchQueue();
    this.readyOrders.clear();
    this.offers.clear();
    this.assignments.clear();
    this.declined.clear();
  }

  addCourier(email: string, position: Position): number {
    return this.couriers.add(email, position).id;
  }








  // pickup and delivery come through dlv/handoff-service.ts, which does the ORD transition first
  startCarrying(actor: Actor, orderId: number): CourierView {
    const courier = this.requireCourier(actor);
    this.couriers.startCarrying(courier, orderId);
    return this.getCourier(actor);
  }

  completeDelivery(actor: Actor, orderId: number): CourierView {
    const courier = this.requireCourier(actor);
    if (this.assignments.get(orderId) !== courier.id) {
      throw new DlvError('This order is not assigned to this courier.');
    }
    this.couriers.completeDelivery(courier, orderId);
    this.assignments.delete(orderId);
    this.readyOrders.delete(orderId);
    return this.getCourier(actor);
  }

  // R-DLV-02: an accepted order is never reassigned, except by this operator command.
  // only works before pickup; the order goes back to the front of the queue and is offered again
  reassign(actor: Actor, orderId: number) {
    if (actor.role !== 'operator') throw new DlvError('Only operators can reassign an order.');
    const courierId = this.assignments.get(orderId);
    const courier = courierId === undefined ? undefined : this.couriers.findById(courierId);
    const pending = this.readyOrders.get(orderId);
    if (!courier || !pending) throw new DlvError(`Order #${orderId} is not assigned to a courier.`);

    this.couriers.release(courier, orderId);
    this.assignments.delete(orderId);
    this.queue.requeueFirst(pending);
    this.dispatchQueuedOrders();
    return {
      orderId,
      previousCourierId: courier.id,
      offeredTo: this.offers.get(orderId)?.courierId ?? null, // null = no idle courier, it waits in the queue
    };
  }

  private requireCourier(actor: Actor): CourierRecord {
    if (actor.role !== 'courier') throw new DlvError('Only couriers can manage courier availability and offers.');
    const courier = this.couriers.findByEmail(actor.email);
    if (!courier) throw new DlvError('Courier account is not configured for delivery.');
    return courier;
  }

  private distanceTo(courier: CourierRecord, restaurantId: string): string | null {
    const destination = this.restaurantPosition(restaurantId);
    return isValidPosition(destination) ? `${distanceKm(courier.position, destination).toFixed(1)} km` : null;
  }

  private dispatchQueuedOrders(): void {
    for (const order of this.queue.list()) {
      if (this.offers.has(order.orderId)) continue;
      const courier = this.nearestEligibleCourier(order.restaurantId, order.orderId);
      // we leave this and later orders queued when no courier is available
      if (!courier) continue;

      const offer: CourierOffer & { courierId: number } = {
        orderId: order.orderId,
        restaurantId: order.restaurantId,
        offeredAt: new Date().toISOString(),
        courierId: courier.id,
      };
      this.couriers.offer(courier, order.orderId);
      this.offers.set(order.orderId, offer);
    }
  }

  // here we use great-circle (haversine) distance, then courier ID as the tie-breaker
  private nearestEligibleCourier(restaurantId: string, orderId: number): CourierRecord | undefined {
    const destination = this.restaurantPosition(restaurantId);
    if (!destination) throw new DlvError(`Restaurant '${restaurantId}' has no lat/lng position.`);
    const skipped = this.declined.get(orderId);
    return this.couriers.eligible()
      .filter(courier => skipped === undefined || !skipped.has(courier.id))
      .sort((a, b) => {
        const distanceA = distanceKm(a.position, destination);
        const distanceB = distanceKm(b.position, destination);
        return distanceA - distanceB || a.id - b.id;
      })[0];
  }
}

// this loads seed data and resolve restaurant locations through the shared live catalog
export function createDispatchService(catalog: RestaurantCatalog): DispatchService {
  const couriers = JSON.parse(
    readFileSync(new URL('./couriers.json', import.meta.url), 'utf8'),
  ) as CourierSeed[];
  return new DispatchService(couriers, restaurantId => catalog.getRestaurant(restaurantId)?.position);
}
