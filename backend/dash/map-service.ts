//Map service is read only, it does not change the state of the system.
// It is used by the DASH to show the map and the status of restaurants and couriers.
// It is also used by the DASH to reset the system to the seeded scenario for repeatable demos. Tests and stuff.

import type { Address } from "../reg.ts";
import type { Actor, OrderService } from "../ord/order-service.ts";
import type {
  DispatchService,
  CourierView,
  CourierState,
} from "../dlv/dispatch-service.ts";
import type {
  Position,
  RestaurantCatalog,
  RestaurantStatus,
} from "../restaurant.ts";
import {
  BUILDING_AT,
  LONG_AT,
  queueBand,
  type QueueBand,
} from "./queue-band.ts";

//MapRestaurant and MapCourier are effectively the objects that make the markers on the map.

export type MapRestaurant = {
  id: string;
  name: string;
  status: RestaurantStatus;
  position: Position;
  queueLength: number;
  band: QueueBand;
  preparing: number; //how many orders
  ready: number;
};

export type MapCourier = {
  id: number;
  state: CourierState;
  position: Position;
  orderId: number | null; // the order the courier has accepted (or is carrying)
};

export type MapView = {
  thresholds: { buildingAt: number; longAt: number };
  restaurants: MapRestaurant[];
  couriers: MapCourier[]; // on-duty couriers only
  unplaced: Array<{ id: string; name: string }>; // restaurants with no valid lat/lng, avoids crash
  myAddress: Address | null; // customers: their own delivery address
  addressLocked: boolean; // customers: true while they have an active order, so the address cannot change
  delivery: { orderId: number; address: Address | null } | null; // couriers: the drop-off, only once they are carrying the order
};

//Makes a proxy like object for reading orders, couriers and restaurants.
const DASH_READER: Actor = { email: "dash@system.local", role: "operator" };

// checks that a position is valid, i.e. has lat/lng and they are within the real-world bounds
function hasValidPosition(
  position: Partial<Position> | undefined,
): position is Position {
  return (
    !!position &&
    typeof position.lat === "number" &&
    Number.isFinite(position.lat) &&
    Math.abs(position.lat) <= 90 &&
    typeof position.lng === "number" &&
    Number.isFinite(position.lng) &&
    Math.abs(position.lng) <= 180
  );
}

export class DashError extends Error {}

//Main function, creates all the data for the map to be rendenred in the App.tsx
export class DashService {
  constructor(
    private catalog: RestaurantCatalog & { reset(): void },
    private orders: OrderService,
    private dispatch: DispatchService,
    private addressOf: (email: string) => Address | undefined,
    // basically this lets reset clean up extra phase stuff
    // without this the core dash reset works but pricing or rvw old records can stick around
    private clearPhaseData?: (actor: Actor) => void,
  ) {}

  //  - restaurants: staff see only their own restaurant, everyone else sees them all
  //  - couriers: use canSeeCourier (operator all on-duty, courier self, restaurant/customer only if holding their order)
  //  - customers also get their own address, couriers the drop-off once carrying

  mapView(actor: Actor): MapView {
    const email = actor.email.toLowerCase();
    const visible = this.catalog //check valid restaurant
      .listRestaurants()
      .filter(
        (restaurant) =>
          actor.role !== "restaurant" || restaurant.staffEmails.includes(email),
      );

    //restaurant queue
    const stats = new Map(
      this.orders
        .queueSummary(DASH_READER)
        .map((queue) => [queue.restaurantId, queue] as const),
    );

    //makes all the restaurant markers, and stores the bad ones
    const restaurants: MapRestaurant[] = [];
    const unplaced: MapView["unplaced"] = [];
    for (const restaurant of visible) {
      if (!hasValidPosition(restaurant.position)) {
        unplaced.push({ id: restaurant.id, name: restaurant.name });
        continue;
      }
      const queueLength = stats.get(restaurant.id)?.queueLength ?? 0;
      restaurants.push({
        id: restaurant.id,
        name: restaurant.name,
        status: restaurant.status,
        position: {
          lat: restaurant.position.lat,
          lng: restaurant.position.lng,
        },
        queueLength,
        band: queueBand(queueLength, restaurant.status),
        preparing: stats.get(restaurant.id)?.preparing.length ?? 0,
        ready: stats.get(restaurant.id)?.ready.length ?? 0,
      });
    }

    const visibleIds = new Set(visible.map((restaurant) => restaurant.id)); //to check if the restaurant can see

    // Courier markers: on-duty only, then role filter (R-DASH-02)
    const couriers: MapCourier[] = this.dispatch
      .listCouriers(DASH_READER)
      .filter((courier) => courier.state !== "offline")
      .filter((courier) => this.canSeeCourier(actor, courier, visibleIds))
      .map((courier) => ({
        id: courier.id,
        state: courier.state,
        position: { ...courier.position },
        orderId: courier.activeOrderId,
      }));

    return {
      thresholds: { buildingAt: BUILDING_AT, longAt: LONG_AT },
      restaurants,
      couriers,
      unplaced,
      myAddress:
        actor.role === "customer"
          ? (this.addressOf(actor.email) ?? null)
          : null,
      addressLocked: actor.role === "customer" && this.hasActiveOrder(actor),
      delivery: actor.role === "courier" ? this.deliveryFor(actor) : null,
    };
  }

  // who gets a courier marker. "has an order" means the courier has accepted it (assigned) or is carrying it,
  // so a customer sees their courier from the moment it is on the way, and an offer nobody accepted yet shows to nobody
  //tracking is implemented on DLV side
  private canSeeCourier(
    actor: Actor,
    courier: CourierView,
    visibleRestaurantIds: Set<string>,
  ): boolean {
    switch (actor.role) {
      case "operator":
        return true;
      case "courier":
        return courier.email.toLowerCase() === actor.email.toLowerCase();
      case "restaurant":
      case "customer": {
        if (courier.activeOrderId === null) return false;
        const order = this.orders.getOrder(DASH_READER, courier.activeOrderId);
        return actor.role === "restaurant"
          ? visibleRestaurantIds.has(order.restaurantId)
          : order.customerEmail.toLowerCase() === actor.email.toLowerCase();
      }
      default:
        return false;
    }
  }

  // an order is active until it is rejected, cancelled or delivered
  private hasActiveOrder(actor: Actor): boolean {
    const finished = new Set<string>(["rejected", "cancelled", "delivered"]);
    return this.orders
      .listOrders(actor)
      .some((order) => !finished.has(order.status));
  }

  // a customer cannot move their delivery address while an order is on its way to them
  assertCanChangeAddress(actor: Actor): void {
    if (this.hasActiveOrder(actor)) {
      throw new DashError(
        "You cannot change your delivery address while an order is active.",
      );
    }
  }

  // a courier only learns the drop-off after pickup
  private deliveryFor(actor: Actor): MapView["delivery"] {
    let courier;
    try {
      courier = this.dispatch.getCourier(actor);
    } catch {
      return null; // this account is not one of the configured couriers
    }
    if (courier.state !== "carrying" || courier.activeOrderId === null)
      return null;
    const order = this.orders.getOrder(DASH_READER, courier.activeOrderId);
    return {
      orderId: order.id,
      address: this.addressOf(order.customerEmail) ?? null,
    };
  }

  // resets the system to the seeded scenario, for repeatable demos and tests. Only operators can do this.
  reset(actor: Actor): { message: string } {
    if (actor.role !== "operator")
      throw new DashError("Only operators can restore the initial state.");
    this.orders.reset(actor);
    this.dispatch.reset(actor);
    this.catalog.reset();
    // this runs whatever extra cleanup phase stuff needs, like rvw ratings
    // basically the demo reset is not fully fresh without this call
    this.clearPhaseData?.(actor);
    return {
      message:
        "Restored the seeded scenario: orders, queues, couriers, restaurants, menus, pricing and ratings.",
    };
  }
}
