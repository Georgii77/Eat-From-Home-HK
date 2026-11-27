import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Actor } from '../ord/order-service.ts';
import { DispatchService, isValidPosition, type CourierSeed } from './dispatch-service.ts';
import { RegService } from '../reg.ts';


// HOW TO RUN: 
// from `backend/`, run `npx tsx --test ord/order.test.ts dlv/dispatch.test.ts`


// could be changed by adding more test cases, but i think this is enough test coverage for the dispatch service, at least for now

const restaurantPosition = { lat: 0, lng: 0 };

function actor(id: number): Actor {
  return { email: `courier${id}@lechef.com`, role: 'courier' };
}

function newService(seeds: CourierSeed[]) {
  return new DispatchService(seeds, restaurantId =>
    restaurantId === 'r1' ? restaurantPosition : undefined);
}

function courier(id: number, lat: number, lng: number): CourierSeed {
  return { id, email: `courier${id}@lechef.com`, position: { lat, lng } };
}

// the dashboard map reads every courier's duty state and position, but only operators may
test('listCouriers is operator-only and reports duty state and position', () => {
  const dlv = newService([courier(1, 3, 5), courier(2, 0, 0)]);
  dlv.setDuty(actor(1), true);
  const list = dlv.listCouriers({ email: 'operator@lechef.com', role: 'operator' });
  assert.deepEqual(list.map(c => [c.id, c.state, c.position]), [
    [1, 'idle', { lat: 3, lng: 5 }],
    [2, 'offline', { lat: 0, lng: 0 }],
  ]);
  assert.throws(() => dlv.listCouriers(actor(1)), /operators/);
});

// we want to basically simulate the ORD ready notification here
function ready(service: DispatchService, orderId: number, status = 'ready' as const) {
  service.orderReady({ orderId, restaurantId: 'r1', status });
}

// the nearest distance wins, whereas equal distances resolve to the smaller courier ID
test('Offers only to the nearest idle courier, breaking ties by id', () => {
  const dlv = newService([courier(2, 1, 0), courier(1, -1, 0), courier(3, 4, 0)]);
  dlv.setDuty(actor(2), true);
  dlv.setDuty(actor(1), true);
  dlv.setDuty(actor(3), true);

  ready(dlv, 1);

  assert.equal(dlv.getCourier(actor(1)).offer?.orderId, 1);
  assert.equal(dlv.getCourier(actor(2)).offer, null);
  assert.equal(dlv.getCourier(actor(3)).offer, null);
});

// basically, a non-ready order must never reach an offer, even if a courier is idle, which is what this test is checking for
// in Montreal a degree of longitude is ~70% as long as a degree of latitude, so the courier 0.012 deg east is nearer than the one 0.01 deg north
test('nearest courier uses real distance, not raw degree differences', () => {
  const dlv = new DispatchService(
    [courier(1, 45.51, -73.57), courier(2, 45.5, -73.558)],
    () => ({ lat: 45.5, lng: -73.57 }),
  );
  dlv.setDuty(actor(1), true);
  dlv.setDuty(actor(2), true);
  dlv.orderReady({ orderId: 1, restaurantId: 'r1', status: 'ready' });
  assert.equal(dlv.getCourier(actor(2)).offer?.orderId, 1);
  assert.equal(dlv.getCourier(actor(1)).offer, null);
});

test('Orders cannot be dispatched before they are ready', () => {
  const dlv = newService([courier(1, 1, 0)]);
  dlv.setDuty(actor(1), true);

  assert.throws(() => dlv.orderReady({
    orderId: 1,
    restaurantId: 'r1',
    status: 'preparing',
  }), /Only ready orders/);
  assert.equal(dlv.getCourier(actor(1)).offer, null);
});

// the test checks that a decline leaves the order queued and the next available courier receives it
test('declining keeps the courier on duty and offers the order to the next courier', () => {
  const dlv = newService([courier(1, 1, 0), courier(2, 2, 0), courier(3, 4, 0)]);
  dlv.setDuty(actor(1), true);
  dlv.setDuty(actor(2), true);
  dlv.setDuty(actor(3), true);
  ready(dlv, 1);

  dlv.declineOffer(actor(1), 1);

  assert.equal(dlv.getCourier(actor(1)).state, 'idle');
  assert.equal(dlv.getCourier(actor(1)).offer, null);
  assert.equal(dlv.getCourier(actor(2)).offer?.orderId, 1);
  assert.equal(dlv.getCourier(actor(3)).offer, null);
});

// this test checks that orders wait without a courier and retry when one becomes idle
test('orders wait without a courier and retry when one becomes idle', () => {
  const dlv = newService([courier(1, 1, 0)]);
  const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
  dlv.setDuty(actor(1), true);
  ready(dlv, 1);
  dlv.acceptOffer(actor(1), 1);

  ready(dlv, 2);
  assert.deepEqual(dlv.listQueuedOrders(operator).map(order => order.orderId), [2]);

  dlv.startCarrying(actor(1), 1);
  dlv.completeDelivery(actor(1), 1);

  assert.equal(dlv.getCourier(actor(1)).offer?.orderId, 2);
  assert.deepEqual(dlv.listQueuedOrders(operator), []);
});

// this one checks that active assignment blocks a second offer and both assigned/carrying duty-off attempts
test('a courier cannot accept another order or go offline with an active order', () => {
  const dlv = newService([courier(1, 1, 0)]);
  dlv.setDuty(actor(1), true);
  ready(dlv, 1);
  dlv.acceptOffer(actor(1), 1);

  ready(dlv, 2);
  assert.equal(dlv.getCourier(actor(1)).offer, null);
  assert.throws(() => dlv.setDuty(actor(1), false), /cannot go offline/);
  dlv.startCarrying(actor(1), 1);
  assert.throws(() => dlv.setDuty(actor(1), false), /cannot go offline/);
  assert.deepEqual(dlv.listQueuedOrders({ email: 'operator@lechef.com', role: 'operator' })
    .map(order => order.orderId), [2]);
});

// this one checks that courier cannot steal another courier's offer, and queue inspection is only for operators
test('couriers can only accept their own offer; the dispatch queue is operator-only', () => {
  const dlv = newService([courier(1, 1, 0), courier(2, 2, 0)]);
  dlv.setDuty(actor(1), true);
  dlv.setDuty(actor(2), true);
  ready(dlv, 1);

  assert.throws(() => dlv.acceptOffer(actor(2), 1), /not offered/);
  assert.throws(() => dlv.listQueuedOrders(actor(1)), /Only operators/);
  assert.throws(() => dlv.setDuty({ email: 'customer@lechef.com', role: 'customer' }, true), /Only couriers/);
});

// declining removes eligibility, and going on duty later triggers another dispatch attempt
test('a declined order stays queued until another courier is idle', () => {
  const dlv = newService([courier(1, 1, 0), courier(2, 3, 0)]);
  const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
  dlv.setDuty(actor(1), true);
  ready(dlv, 1);

  dlv.declineOffer(actor(1), 1);
  assert.equal(dlv.getCourier(actor(1)).state, 'idle');
  assert.equal(dlv.getCourier(actor(1)).offer, null);
  assert.deepEqual(dlv.listQueuedOrders(operator).map(order => order.orderId), [1]);

  dlv.setDuty(actor(2), true);
  assert.equal(dlv.getCourier(actor(2)).offer?.orderId, 1);
  assert.equal(dlv.getCourier(actor(1)).offer, null);
});

// this is to ensure only an operator may reset DLV, and reset restores offline couriers and an empty queue
test('operator reset clears queued orders and restores couriers to offline', () => {
  const dlv = newService([courier(1, 1, 0)]);
  const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
  dlv.setDuty(actor(1), true);
  ready(dlv, 1);
  dlv.declineOffer(actor(1), 1);
  assert.deepEqual(dlv.listQueuedOrders(operator).map(order => order.orderId), [1]);

  assert.throws(() => dlv.reset(actor(1)), /Only operators/);
  dlv.reset(operator);

  assert.equal(dlv.getCourier(actor(1)).state, 'offline');
  assert.deepEqual(dlv.listQueuedOrders(operator), []);
});

test('a courier registered by an operator gets a dispatch record and can go on duty', () => {
  const reg = new RegService([{ name: 'Courier', email: 'courier1@lechef.com', password: 'pass12345', role: 'courier' }]);
  const dlv = newService([courier(1, 3, 5)]);
  const user = reg.register('New Courier', 'courier2@lechef.com', 'pass12345', 'courier');
  assert.equal(user.role, 'courier');
  assert.equal(dlv.addCourier(user.email, { lat: 1, lng: 1 }), 2);
  assert.equal(dlv.setDuty(actor(2), true).state, 'idle');
  assert.throws(() => reg.register('Again', 'courier2@lechef.com', 'pass12345', 'courier'), /Email already exists/);
});

test('a registered courier keeps the position they gave and is dispatched by it', () => {
  const dlv = newService([courier(1, 3, 5)]);
  dlv.addCourier('courier2@lechef.com', { lat: 1, lng: 0 });
  assert.deepEqual(dlv.getCourier(actor(2)).position, { lat: 1, lng: 0 });
  dlv.setDuty(actor(1), true);
  dlv.setDuty(actor(2), true);
  ready(dlv, 1);
  assert.equal(dlv.getCourier(actor(2)).offer?.orderId, 1);
  assert.equal(dlv.getCourier(actor(1)).offer, null);
});

test('only finite lat/lng inside the valid range count as a position', () => {
  assert.equal(isValidPosition({ lat: 45.5, lng: -73.5 }), true);
  assert.equal(isValidPosition(undefined), false);
  assert.equal(isValidPosition({ lat: 91, lng: 0 }), false);
  assert.equal(isValidPosition({ lat: 0, lng: 181 }), false);
  assert.equal(isValidPosition({ lat: '45' as unknown as number, lng: 0 }), false);
});

test('an offer and the accepted order show the courier distance to the restaurant', () => {
  const dlv = newService([courier(1, 0, 0.5), courier(2, 10, 0)]);
  dlv.setDuty(actor(1), true);
  ready(dlv, 1);
  assert.equal(dlv.getCourier(actor(1)).offer?.distance, '55.6 km');
  assert.equal(dlv.getCourier(actor(1)).activeDistance, null);
  const accepted = dlv.acceptOffer(actor(1), 1);
  assert.equal(accepted.offer, null);
  assert.equal(accepted.activeDistance, '55.6 km');
  assert.equal(dlv.getCourier(actor(2)).activeDistance, null);
});
