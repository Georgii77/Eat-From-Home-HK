// tests for the courier handoffs and the operator reassignment (DLV member 3).
// these use the real OrderService and DispatchService together, so they also check the ORD integration
// (state guards R-ORD-04 and event ids R-ORD-05).
// run from backend/: npx tsx --test ord/order.test.ts dlv/dispatch.test.ts dlv/handoff.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeedCatalog, type Restaurant } from '../ord/catalog.ts';
import { OrderService, type Actor } from '../ord/order-service.ts';
import { DispatchService } from './dispatch-service.ts';
import { HandoffService, type DeliveredOrderEvent } from './handoff-service.ts';

const customer: Actor = { email: 'customer@lechef.com', role: 'customer' };
const staff: Actor = { email: 'restaurant@lechef.com', role: 'restaurant' };
const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
const courier1: Actor = { email: 'courier1@lechef.com', role: 'courier' };
const courier2: Actor = { email: 'courier2@lechef.com', role: 'courier' };

function setup() {
  const restaurants: Restaurant[] = [
    { id: 'r1', name: 'LeChef Downtown', status: 'open', staffEmails: ['restaurant@lechef.com'], menu: [
      { id: 'm1', name: 'Filet Mignon', price: 55, status: 'available' },
    ] },
  ];
  const orders = new OrderService(new SeedCatalog(restaurants));
  // courier 1 is closer to the restaurant (lat 0, lng 0) than courier 2
  const dispatch = new DispatchService([
    { id: 1, email: 'courier1@lechef.com', position: { lat: 1, lng: 0 } },
    { id: 2, email: 'courier2@lechef.com', position: { lat: 3, lng: 0 } },
  ], id => (id === 'r1' ? { lat: 0, lng: 0 } : undefined));
  const handoffs = new HandoffService(orders, dispatch);
  const delivered: DeliveredOrderEvent[] = [];
  handoffs.onDelivered(event => delivered.push(event));

  // places an order and takes it to ready, like the server does (ORD -> DLV)
  function readyOrder(): number {
    const { id } = orders.placeOrder(customer, { itemName: 'Filet Mignon', quantity: 2 });
    for (const status of ['accepted', 'preparing', 'ready']) orders.changeStatus(staff, id, status);
    dispatch.orderReady({ orderId: id, restaurantId: 'r1', status: 'ready' });
    return id;
  }
  return { orders, dispatch, handoffs, delivered, readyOrder };
}

// ----- happy path -----

test('happy path: ready -> picked_up -> delivered, courier assigned -> carrying -> idle', () => {
  const { orders, dispatch, handoffs, delivered, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);
  assert.equal(dispatch.getCourier(courier1).state, 'assigned');

  const pickup = handoffs.confirmPickup(courier1, id);
  assert.equal(pickup.order.status, 'picked_up');
  assert.equal(pickup.courier.state, 'carrying');

  const delivery = handoffs.confirmDelivery(courier1, id);
  assert.equal(delivery.order.status, 'delivered');
  assert.equal(delivery.courier.state, 'idle');
  assert.equal(delivery.courier.activeOrderId, null);

  // R-ORD-05: every transition has an event id, the last two were done by the courier
  const events = orders.getOrderEvents(operator, id);
  assert.deepEqual(events.map(e => e.to), ['placed', 'accepted', 'preparing', 'ready', 'picked_up', 'delivered']);
  assert.deepEqual(events.slice(-2).map(e => e.actor), ['courier1@lechef.com', 'courier1@lechef.com']);

  // PRC gets one delivered event with what it needs to compute the charge
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].orderId, id);
  assert.equal(delivered[0].courierId, 1);
  assert.equal(delivered[0].customerEmail, 'customer@lechef.com');
  assert.deepEqual(delivered[0].items.map(i => [i.name, i.price, i.quantity]), [['Filet Mignon', 55, 2]]);
  assert.equal(delivered[0].eventId, events.at(-1)?.eventId);
});

// ----- forbidden transitions (R-ORD-04, R-DASH-05) -----

test('cannot pick up an order that was only offered, not accepted', () => {
  const { orders, dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const id = readyOrder();
  assert.equal(dispatch.getCourier(courier1).offer?.orderId, id);
  assert.throws(() => handoffs.confirmPickup(courier1, id), /Accept the offer first/);
  assert.equal(orders.getOrder(operator, id).status, 'ready');
});

test('cannot confirm delivery before pickup, and nothing changes', () => {
  const { orders, dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);

  assert.throws(() => handoffs.confirmDelivery(courier1, id), /before confirming delivery/);
  assert.equal(orders.getOrder(operator, id).status, 'ready');
  assert.equal(dispatch.getCourier(courier1).state, 'assigned');
  assert.equal(orders.getOrderEvents(operator, id).length, 4); // no event for the refused command
});

test('cannot pick up twice or deliver twice', () => {
  const { dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);
  handoffs.confirmPickup(courier1, id);
  assert.throws(() => handoffs.confirmPickup(courier1, id), /already picked up/);
  handoffs.confirmDelivery(courier1, id);
  assert.throws(() => handoffs.confirmDelivery(courier1, id), /not assigned to you/);
});

test('the State pattern refuses picked_up / delivered from the wrong state (ORD level)', () => {
  const { orders } = setup();
  const { id } = orders.placeOrder(customer, { itemName: 'Filet Mignon' });
  orders.changeStatus(staff, id, 'accepted');
  // even a courier calling ORD directly can't skip ready
  assert.throws(() => orders.confirmPickup(courier1, id), /cannot become 'picked_up'/);
  assert.throws(() => orders.confirmDelivery(courier1, id), /cannot become 'delivered'/);
  // and the restaurant can't use the normal status route for courier steps
  assert.throws(() => orders.changeStatus(staff, id, 'picked_up'), /Unknown status/);
  assert.equal(orders.getOrder(operator, id).status, 'accepted');
});

// ----- permissions -----

test('only the assigned courier can confirm pickup or delivery', () => {
  const { orders, dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  dispatch.setDuty(courier2, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);

  assert.throws(() => handoffs.confirmPickup(courier2, id), /not assigned to you/);
  for (const actor of [customer, staff, operator]) {
    assert.throws(() => handoffs.confirmPickup(actor, id), /Only couriers/);
  }
  assert.throws(() => orders.confirmPickup(staff, id), /Only the assigned courier/);
  assert.equal(orders.getOrder(operator, id).status, 'ready');
});

// ----- R-DLV-03: one order at a time, no going offline while carrying -----

test('a courier cannot go offline while carrying, and holds only one order at a time', () => {
  const { orders, dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const first = readyOrder();
  dispatch.acceptOffer(courier1, first);
  handoffs.confirmPickup(courier1, first);
  assert.throws(() => dispatch.setDuty(courier1, false), /cannot go offline/);

  // second order is ready while the only courier is carrying -> it waits (no second order for courier 1)
  const second = readyOrder();
  assert.equal(dispatch.getCourier(courier1).offer, null);
  assert.deepEqual(dispatch.listQueuedOrders(operator).map(o => o.orderId), [second]);

  // delivering frees the courier and the queued order is offered right away (R-DLV-04)
  handoffs.confirmDelivery(courier1, first);
  assert.equal(dispatch.getCourier(courier1).offer?.orderId, second);
  assert.equal(orders.getOrder(operator, second).status, 'ready');
});

// ----- R-DLV-02: operator reassignment -----

test('operator can reassign an accepted order before pickup; it goes to the next nearest courier', () => {
  const { orders, dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  dispatch.setDuty(courier2, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);

  const result = handoffs.reassign(operator, id);
  assert.equal(result.previousCourierId, 1);
  assert.equal(result.offeredTo, 2);
  assert.equal(dispatch.getCourier(courier1).state, 'offline'); // stalled courier is taken off duty
  assert.equal(dispatch.getCourier(courier2).offer?.orderId, id);

  // the reassignment is in the event log (order stays ready)
  const last = orders.getOrderEvents(operator, id).at(-1)!;
  assert.equal(last.eventId, result.eventId);
  assert.deepEqual([last.from, last.to, last.role], ['ready', 'ready', 'operator']);
  assert.match(last.reason ?? '', /from courier #1/);

  // the new courier can finish the delivery
  dispatch.acceptOffer(courier2, id);
  handoffs.confirmPickup(courier2, id);
  assert.equal(handoffs.confirmDelivery(courier2, id).order.status, 'delivered');
});

test('reassignment: operator only, not after pickup, and waits in the queue if nobody is idle', () => {
  const { dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);

  for (const actor of [customer, staff, courier1]) {
    assert.throws(() => handoffs.reassign(actor, id), /Only operators/);
  }
  const result = handoffs.reassign(operator, id);
  assert.equal(result.offeredTo, null);
  assert.deepEqual(dispatch.listQueuedOrders(operator).map(o => o.orderId), [id]);

  // courier 2 comes on duty -> gets the order (retry, R-DLV-04)
  dispatch.setDuty(courier2, true);
  dispatch.acceptOffer(courier2, id);
  handoffs.confirmPickup(courier2, id);
  assert.throws(() => handoffs.reassign(operator, id), /already picked up/);
  assert.throws(() => handoffs.reassign(operator, 999), /not assigned to a courier/);
});

// ----- visibility -----

test('a courier can follow the order while it is ready or on the way', () => {
  const { orders, dispatch, handoffs, readyOrder } = setup();
  dispatch.setDuty(courier1, true);
  const id = readyOrder();
  dispatch.acceptOffer(courier1, id);
  assert.deepEqual(orders.listOrders(courier1).map(o => o.status), ['ready']);
  handoffs.confirmPickup(courier1, id);
  assert.deepEqual(orders.listOrders(courier1).map(o => o.status), ['picked_up']);
});
