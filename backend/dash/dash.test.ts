import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CatalogStore, type Restaurant } from '../restaurant.ts';
import { OrderService, type Actor } from '../ord/order-service.ts';
import { DispatchService } from '../dlv/dispatch-service.ts';
import type { Address } from '../reg.ts';
import { queueBand } from './queue-band.ts';
import { DashService } from './map-service.ts';

// HOW TO RUN: from `backend/`, run `npx tsx --test dash/dash.test.ts`

const customer: Actor = { email: 'customer@lechef.com', role: 'customer' };
const staff: Actor = { email: 'restaurant@lechef.com', role: 'restaurant' };
const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
const courierActor: Actor = { email: 'courier@lechef.com', role: 'courier' };

function restaurants(): Restaurant[] {
  return [
    { id: 'r1', name: 'Open Place', type: 'fine_dining', status: 'open', position: { lat: 45.5, lng: -73.57 },
      staffEmails: ['restaurant@lechef.com'], menu: [{ id: 'm1', name: 'Soup', price: 5, status: 'available' }] },
    { id: 'r2', name: 'Paused Place', type: 'fine_dining', status: 'paused', position: { lat: 45.52, lng: -73.58 },
      staffEmails: [], menu: [] },
  ];
}

function setup(list = restaurants()) {
  const catalog = new CatalogStore(list);
  const orders = new OrderService(catalog);
  const dispatch = new DispatchService(
    [{ id: 1, email: 'courier@lechef.com', position: { lat: 45.51, lng: -73.55 } }],
    id => catalog.getRestaurant(id)?.position,
  );
  const addresses: Record<string, Address> = {
    'customer@lechef.com': { text: '1 Test Street', lat: 45.52, lng: -73.59 },
  };
  const dash = new DashService(catalog, orders, dispatch, email => addresses[email]);
  return { catalog, orders, dispatch, dash, addresses };
}

// R-DASH-03
test('queue bands: short under 3, building 3-5, long at 6+, paused is always long', () => {
  assert.equal(queueBand(0, 'open'), 'short');
  assert.equal(queueBand(2, 'open'), 'short');
  assert.equal(queueBand(3, 'open'), 'building');
  assert.equal(queueBand(5, 'open'), 'building');
  assert.equal(queueBand(6, 'open'), 'long');
  assert.equal(queueBand(0, 'paused'), 'long');
  assert.equal(queueBand(4, 'closed'), 'building'); // the spec only singles out paused
});

test('map view counts queued orders per restaurant and bands them', () => {
  const { orders, dash } = setup();
  for (let i = 0; i < 3; i++) orders.changeStatus(staff, orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] }).id, 'accepted');
  const open = dash.mapView(operator).restaurants.find(r => r.id === 'r1')!;
  assert.equal(open.queueLength, 3);
  assert.equal(open.band, 'building');
});

// R-DASH-02 + role scoping
test('couriers appear for operators only, and only while on duty', () => {
  const { dispatch, dash } = setup();
  assert.deepEqual(dash.mapView(operator).couriers, []); // courier starts offline
  dispatch.setDuty(courierActor, true);
  assert.deepEqual(dash.mapView(operator).couriers, [
    { id: 1, state: 'idle', position: { lat: 45.51, lng: -73.55 }, orderId: null },
  ]);
  assert.deepEqual(dash.mapView(customer).couriers, []);
  assert.deepEqual(dash.mapView(staff).couriers, []); // on duty but holding no order for their restaurant
});

test('a restaurant sees only couriers that hold an order for its own restaurant', () => {
  const list = restaurants();
  list[1].staffEmails = ['other@lechef.com']; // r2 now has its own staff account
  const { orders, dispatch, dash } = setup(list);
  const otherStaff: Actor = { email: 'other@lechef.com', role: 'restaurant' };
  const id = orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] }).id;
  dispatch.setDuty(courierActor, true);
  dispatch.orderReady({ orderId: id, restaurantId: 'r1', status: 'ready' });
  assert.deepEqual(dash.mapView(staff).couriers, []); // only offered so far, not their order yet
  dispatch.acceptOffer(courierActor, id);
  assert.deepEqual(dash.mapView(staff).couriers.map(c => [c.id, c.state, c.orderId]), [[1, 'assigned', id]]);
  assert.deepEqual(dash.mapView(otherStaff).couriers, []); // a different restaurant's staff never sees it
  assert.deepEqual(dash.mapView(operator).couriers.map(c => c.id), [1]);
});

// R-DASH-02: who sees which courier
test('a courier sees themselves (only while on duty), never another courier', () => {
  const catalog = new CatalogStore(restaurants());
  const orders = new OrderService(catalog);
  const dispatch = new DispatchService(
    [{ id: 1, email: 'courier@lechef.com', position: { lat: 45.51, lng: -73.55 } },
     { id: 2, email: 'courier2@lechef.com', position: { lat: 45.53, lng: -73.6 } }],
    id => catalog.getRestaurant(id)?.position,
  );
  const dash = new DashService(catalog, orders, dispatch, () => undefined);
  const courier2: Actor = { email: 'courier2@lechef.com', role: 'courier' };

  assert.deepEqual(dash.mapView(courierActor).couriers, []); // off duty: not on the map
  dispatch.setDuty(courierActor, true);
  dispatch.setDuty(courier2, true);
  assert.deepEqual(dash.mapView(courierActor).couriers.map(c => c.id), [1]);
  assert.deepEqual(dash.mapView(courier2).couriers.map(c => c.id), [2]);
  assert.deepEqual(dash.mapView(operator).couriers.map(c => c.id), [1, 2]);
});

test('a customer sees the courier holding their order, from acceptance on, and nobody elses', () => {
  const { orders, dispatch, dash } = setup();
  const id = orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] }).id;
  const other: Actor = { email: 'someone.else@lechef.com', role: 'customer' };
  dispatch.setDuty(courierActor, true);
  dispatch.orderReady({ orderId: id, restaurantId: 'r1', status: 'ready' });
  assert.deepEqual(dash.mapView(customer).couriers, []); // only offered so far

  dispatch.acceptOffer(courierActor, id);
  assert.deepEqual(dash.mapView(customer).couriers.map(c => [c.id, c.state]), [[1, 'assigned']]);
  assert.deepEqual(dash.mapView(other).couriers, []); // another customer never sees it

  dispatch.startCarrying(courierActor, id);
  assert.deepEqual(dash.mapView(customer).couriers.map(c => [c.id, c.state]), [[1, 'carrying']]);

  dispatch.completeDelivery(courierActor, id);
  assert.deepEqual(dash.mapView(customer).couriers, []); // delivered: the courier is idle again, no longer theirs
});

// customers cannot move their delivery address while an order is active
test('address is locked while an order is active, and free again once it is cancelled', () => {
  const { orders, dash } = setup();
  assert.equal(dash.mapView(customer).addressLocked, false);
  assert.doesNotThrow(() => dash.assertCanChangeAddress(customer));
  const id = orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] }).id;
  assert.equal(dash.mapView(customer).addressLocked, true);
  assert.throws(() => dash.assertCanChangeAddress(customer), /while an order is active/);
  orders.changeStatus(customer, id, 'cancelled');
  assert.equal(dash.mapView(customer).addressLocked, false);
  assert.doesNotThrow(() => dash.assertCanChangeAddress(customer));
});

test('the address lock is per customer', () => {
  const { orders, dash } = setup();
  orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] });
  assert.equal(dash.mapView({ email: 'someone.else@lechef.com', role: 'customer' }).addressLocked, false);
});

test('dash reset is operator only and runs the extra cleanup once', () => {
  const calls: string[] = [];
  const { catalog, orders, dispatch } = setup();
  const dash = new DashService(catalog, orders, dispatch, () => undefined, actor => { calls.push(actor.email); });
  assert.throws(() => dash.reset(customer), /Only operators/);
  assert.deepEqual(calls, []);
  orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] });
  assert.match(dash.reset(operator).message, /Restored the seeded scenario/);
  assert.deepEqual(calls, ['operator@lechef.com']);
  assert.deepEqual(orders.listOrders(operator), []);
});

test('dash reset without an extra cleanup still restores the seeded scenario', () => {
  const { orders, dash } = setup();
  orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] });
  assert.match(dash.reset(operator).message, /Restored the seeded scenario/);
  assert.deepEqual(orders.listOrders(operator), []);
});
