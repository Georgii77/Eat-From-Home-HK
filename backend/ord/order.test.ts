// unit tests for the order part. uses node's built in test runner so nothing else to install
// run from the backend folder: npx tsx --test ord/order.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeedCatalog, type Restaurant } from './catalog.ts';
import { OrderService, type Actor } from './order-service.ts';

const customer: Actor = { email: 'customer@lechef.com', role: 'customer' };
const otherCustomer: Actor = { email: 'other@lechef.com', role: 'customer' };
const staff: Actor = { email: 'restaurant@lechef.com', role: 'restaurant' };
const otherStaff: Actor = { email: 'bistro@lechef.com', role: 'restaurant' };
const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
const courier: Actor = { email: 'courier@lechef.com', role: 'courier' };

function newService() {
  const restaurants: Restaurant[] = [
    { id: 'r1', name: 'LeChef Downtown', status: 'open', staffEmails: ['restaurant@lechef.com'], menu: [
      { id: 'm1', name: 'Filet Mignon', price: 55, status: 'available' },
      { id: 'm2', name: 'Lobster Bisque', price: 24, status: 'available' },
      { id: 'm3', name: 'Truffle Risotto', price: 38, status: 'sold_out' },
    ] },
    { id: 'r2', name: 'Le Petit Bistro', status: 'paused', staffEmails: ['bistro@lechef.com'], menu: [
      { id: 'm4', name: 'Duck Confit', price: 42, status: 'available' },
    ] },
    { id: 'r3', name: 'Chez Open', status: 'open', staffEmails: [], menu: [
      { id: 'm5', name: 'Croissant', price: 4, status: 'available' },
    ] },
  ];
  return new OrderService(new SeedCatalog(restaurants));
}

// ----- demo flow + lifecycle (R-ORD-04) -----

test('happy path: placed -> accepted -> preparing -> ready', () => {
  const ord = newService();
  const order = ord.placeOrder(customer, { itemName: 'Filet Mignon', price: 55, quantity: 1 }); // same body the dashboard sends
  assert.equal(order.status, 'placed');
  assert.equal(ord.changeStatus(staff, order.id, 'accepted').status, 'accepted');
  assert.equal(ord.changeStatus(staff, order.id, 'preparing').status, 'preparing');
  assert.equal(ord.changeStatus(staff, order.id, 'ready').status, 'ready');
});

test('R-ORD-04: transitions that skip a state are rejected and change nothing', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.throws(() => ord.changeStatus(staff, id, 'ready'), /cannot become 'ready'/);
  assert.throws(() => ord.changeStatus(staff, id, 'preparing'), /cannot become 'preparing'/);
  ord.changeStatus(staff, id, 'accepted');
  assert.throws(() => ord.changeStatus(staff, id, 'ready'), /no skipped steps/);
  assert.throws(() => ord.changeStatus(staff, id, 'accepted'), /cannot become 'accepted'/); // no repeating either
  assert.equal(ord.getOrder(staff, id).status, 'accepted');
  assert.equal(ord.getOrderEvents(staff, id).length, 2); // placed + accepted only
});

test('R-ORD-04: rejected is final and keeps its reason', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  const rejected = ord.changeStatus(staff, id, 'rejected', 'Kitchen is closing');
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.rejectionReason, 'Kitchen is closing');
  assert.throws(() => ord.changeStatus(staff, id, 'accepted'), /final/);
  // no reason given -> default one
  const second = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.equal(ord.changeStatus(staff, second.id, 'rejected').rejectionReason, 'Rejected by the restaurant.');
});

test('a ready order cannot be rejected or cancelled', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  for (const status of ['accepted', 'preparing', 'ready']) ord.changeStatus(staff, id, status);
  assert.throws(() => ord.changeStatus(staff, id, 'rejected'));
  assert.throws(() => ord.changeStatus(operator, id, 'cancelled'));
});

test('unknown statuses are refused', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.throws(() => ord.changeStatus(staff, id, 'delivered'), /Unknown status/);
  assert.throws(() => ord.changeStatus(staff, id, undefined), /Unknown status/);
});

// ----- event ids (R-ORD-05) -----

test('R-ORD-05: every transition is recorded with a unique event id', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  for (const status of ['accepted', 'preparing', 'ready']) ord.changeStatus(staff, id, status);
  const events = ord.getOrderEvents(customer, id);
  assert.deepEqual(events.map(e => e.eventId), ['EVT-0001', 'EVT-0002', 'EVT-0003', 'EVT-0004']);
  assert.deepEqual(events.map(e => [e.from, e.to]),
    [[null, 'placed'], ['placed', 'accepted'], ['accepted', 'preparing'], ['preparing', 'ready']]);
  assert.equal(events[1].actor, 'restaurant@lechef.com');
  assert.equal(ord.getOrder(customer, id).lastEventId, 'EVT-0004');
  assert.ok(Object.isFrozen(events[0]), 'events cannot be edited');
});

test('R-ORD-05: a refused command records no event', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.throws(() => ord.changeStatus(customer, id, 'accepted'));
  assert.throws(() => ord.changeStatus(staff, id, 'ready'));
  assert.equal(ord.listEvents(operator).length, 1);
});

// ----- preparation queue (R-ORD-03) -----

test('R-ORD-03: accepted orders are prepared in arrival order', () => {
  const ord = newService();
  const first = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  const second = ord.placeOrder(otherCustomer, { itemName: 'Lobster Bisque' });
  // accept them in the wrong order, the queue should still go by arrival
  ord.changeStatus(staff, second.id, 'accepted');
  ord.changeStatus(staff, first.id, 'accepted');
  const [queue] = ord.queueSummary(staff);
  assert.deepEqual(queue.queue.map(q => q.orderId), [first.id, second.id]);
  assert.equal(ord.getOrder(staff, first.id).queuePosition, 1);
  assert.equal(ord.getOrder(staff, second.id).queuePosition, 2);

  assert.throws(() => ord.changeStatus(staff, second.id, 'preparing'), /must wait/);
  ord.changeStatus(staff, first.id, 'preparing');
  ord.changeStatus(staff, second.id, 'preparing');
  const [after] = ord.queueSummary(staff);
  assert.equal(after.queueLength, 0);
  assert.deepEqual(after.preparing, [first.id, second.id]);
});

test('R-ORD-03: the queue never refuses an order (no capacity limit)', () => {
  const ord = newService();
  for (let i = 0; i < 25; i++) {
    const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
    ord.changeStatus(staff, id, 'accepted');
  }
  assert.equal(ord.queueSummary(staff)[0].queueLength, 25);
});

test('queues are per restaurant', () => {
  const ord = newService();
  const a = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  ord.placeOrder(customer, { restaurantId: 'r3', items: [{ itemId: 'm5', quantity: 2 }] });
  ord.changeStatus(staff, a.id, 'accepted');
  const summary = ord.queueSummary(operator);
  assert.equal(summary.find(r => r.restaurantId === 'r1')?.queueLength, 1);
  assert.equal(summary.find(r => r.restaurantId === 'r3')?.queueLength, 0);
});

// ----- placing orders (R-ORD-02) -----

test('R-ORD-02: cannot order a sold-out item or from a paused restaurant', () => {
  const ord = newService();
  assert.throws(() => ord.placeOrder(customer, { itemName: 'Truffle Risotto' }), /sold out/);
  assert.throws(() => ord.placeOrder(customer, { itemName: 'Duck Confit' }), /paused/);
  assert.equal(ord.listOrders(operator).length, 0);
});

test('placement validates quantity, items and uses the menu price', () => {
  const ord = newService();
  for (const quantity of [0, -1, 1.5]) {
    assert.throws(() => ord.placeOrder(customer, { itemName: 'Filet Mignon', quantity }), /Quantity/);
  }
  assert.throws(() => ord.placeOrder(customer, {}), /at least one/);
  assert.throws(() => ord.placeOrder(customer, { itemName: 'Pizza' }), /not found/);
  assert.throws(() => ord.placeOrder(customer, { items: [{ itemId: 'm1' }, { itemId: 'm5' }] }), /one restaurant/);
  const order = ord.placeOrder(customer, { items: [{ itemId: 'm1', quantity: 2 }, { name: 'lobster bisque' }], price: 1 } as never);
  assert.equal(order.total, 55 * 2 + 24); // price from the frontend is ignored
});

// ----- permissions -----

test('permissions: only customers place orders', () => {
  const ord = newService();
  assert.throws(() => ord.placeOrder(staff, { itemName: 'Filet Mignon' }), /Only customers/);
  assert.throws(() => ord.placeOrder(courier, { itemName: 'Filet Mignon' }), /Only customers/);
  assert.throws(() => ord.placeOrder(operator, { itemName: 'Filet Mignon' }), /administrative/);
});

test('permissions: only staff of that restaurant accept / prepare / mark ready', () => {
  const ord = newService();
  const { id } = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.throws(() => ord.changeStatus(customer, id, 'accepted'), /Only restaurant staff/);
  assert.throws(() => ord.changeStatus(operator, id, 'accepted'), /Operators cannot/);
  assert.throws(() => ord.changeStatus(otherStaff, id, 'accepted'), /not found/); // can't even see it
  assert.equal(ord.getOrder(operator, id).status, 'placed');
});

test('permissions: cancelling', () => {
  const ord = newService();
  const a = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.equal(ord.changeStatus(customer, a.id, 'cancelled').status, 'cancelled');

  const b = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  ord.changeStatus(staff, b.id, 'accepted');
  assert.throws(() => ord.changeStatus(customer, b.id, 'cancelled'), /still placed/);
  assert.throws(() => ord.changeStatus(staff, b.id, 'cancelled'), /Only the customer/);
  assert.equal(ord.changeStatus(operator, b.id, 'cancelled').status, 'cancelled');
  assert.equal(ord.queueSummary(staff)[0].queueLength, 0, 'cancelled order leaves the queue');
});

test('permissions: each role only sees its own orders', () => {
  const ord = newService();
  const mine = ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  ord.placeOrder(otherCustomer, { itemName: 'Filet Mignon' });
  ord.placeOrder(otherCustomer, { restaurantId: 'r3', items: [{ itemId: 'm5' }] });
  assert.deepEqual(ord.listOrders(customer).map(o => o.id), [mine.id]);
  assert.equal(ord.listOrders(staff).length, 2);       // only LeChef Downtown orders
  assert.equal(ord.listOrders(operator).length, 3);    // operator sees everything
  assert.equal(ord.listOrders(courier).length, 0);     // couriers only see ready orders
  assert.throws(() => ord.getOrder(otherCustomer, mine.id), /not found/);
  assert.throws(() => ord.queueSummary(customer), /Only restaurant staff and operators/);
});

test('reset is operator only and restores the initial state', () => {
  const ord = newService();
  ord.placeOrder(customer, { itemName: 'Filet Mignon' });
  assert.throws(() => ord.reset(staff), /Only operators/);
  ord.reset(operator);
  assert.equal(ord.listOrders(operator).length, 0);
  assert.equal(ord.listEvents(operator).length, 0);
  assert.equal(ord.placeOrder(customer, { itemName: 'Filet Mignon' }).id, 1);
});
