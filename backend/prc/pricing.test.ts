
// Phase III - Person 4: PRC tests (R-PRC-01, 02, 03)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { SeedCatalog, type Restaurant } from '../ord/catalog.ts';
import { OrderService, type Actor } from '../ord/order-service.ts';
import { DispatchService } from '../dlv/dispatch-service.ts';
import { HandoffService } from '../dlv/handoff-service.ts';
import {
  computeFare,
  loadPricingFees,
  PricingService,
  type PricingFees,
} from './pricing-service.ts';

const fees: PricingFees = {
  deliveryFee: 4.99,
  serviceFee: 1.50,
  smallOrderThreshold: 20,
  smallOrderSurcharge: 2,
};

const customer: Actor = {
  email: 'customer@lechef.com', role: 'customer'
};
const anotherCustomer: Actor = {
  email: 'other@lechef.com', role: 'customer'
};
const staff: Actor = {
  email: 'restaurant@lechef.com', role: 'restaurant'
};
const otherStaff: Actor = {
  email: 'otherrestaurant@lechef.com', role: 'restaurant'
};
const courier: Actor = {
  email: 'courier1@lechef.com', role: 'courier'
};
const anotherCourier: Actor = {
  email: 'courier2@lechef.com', role: 'courier'
};
const operator: Actor = {
  email: 'operator@lechef.com', role: 'operator'
};

const line = (price: number, quantity = 1) => ({
  itemId: 'm1',
  name: 'Meal',
  price,
  quantity,
});

function setup() {
  const restaurants: Restaurant[] = [{
    id: 'r1',
    name: 'LeChef Downtown',
    status: 'open',
    staffEmails: [staff.email],
    menu: [{
      id: 'm1',
      name: 'Meal',
      price: 12.50,
      status: 'available',
    }],
  }];

  const catalog = new SeedCatalog(restaurants);
  const orders = new OrderService(catalog);

  const dispatch = new DispatchService([
    {
      id: 1,
      email: courier.email,
      position: { lat: 0, lng: 0 },
    },
    {
      id: 2,
      email: anotherCourier.email,
      position: { lat: 3, lng: 0 },
    },
  ], id => id === 'r1'
    ? { lat: 0, lng: 0 }
    : undefined
  );

  const pricing = new PricingService(
    catalog,
    orders,
    new Map([
      [courier.email, 1],
      [anotherCourier.email, 2],
    ]),
    fees
  );

  const handoffs = new HandoffService(orders, dispatch);

  // Same delivery-to-pricing integration as server.ts
  handoffs.onDelivered(event => pricing.recordDelivery(event));

  function deliver(buyer: Actor = customer, rider: Actor = courier) {
    dispatch.setDuty(rider, true);

    const order = orders.placeOrder(buyer, {
      restaurantId: 'r1',
      items: [{ itemId: 'm1', quantity: 2 }],
    });

    for (const status of [
      'accepted',
      'preparing',
      'ready',
    ] as const) {
      orders.changeStatus(staff, order.id, status);
    }

    dispatch.orderReady({
      orderId: order.id,
      restaurantId: 'r1',
      status: 'ready',
    });

    dispatch.acceptOffer(rider, order.id);
    handoffs.confirmPickup(rider, order.id);
    handoffs.confirmDelivery(rider, order.id);

    return order.id;
  }

  return {
    catalog,
    orders,
    pricing,
    dispatch,
    handoffs,
    deliver,
  };
}

// R-PRC-01: Fare calculation

test('R-PRC-01: subtotal below threshold includes surcharge', () => {
  assert.deepEqual(computeFare([line(6.50, 2)], fees), {
    subtotal: 13,
    deliveryFee: 4.99,
    serviceFee: 1.50,
    smallOrderSurcharge: 2,
    total: 21.49,
  });
});

test('R-PRC-01: exact threshold has no surcharge', () => {
  assert.deepEqual(computeFare([line(20)], fees), {
    subtotal: 20,
    deliveryFee: 4.99,
    serviceFee: 1.50,
    smallOrderSurcharge: 0,
    total: 26.49,
  });

  assert.equal(
    computeFare([line(19.99)], fees).smallOrderSurcharge,
    2
  );
});

test('R-PRC-01: multiple items and quantities', () => {
  assert.deepEqual(
    computeFare([line(10.25, 2), line(4.35, 3)], fees),
    {
      subtotal: 33.55,
      deliveryFee: 4.99,
      serviceFee: 1.50,
      smallOrderSurcharge: 0,
      total: 40.04,
    }
  );
});

test('R-PRC-01: integer-cent calculations avoid rounding errors', () => {
  assert.deepEqual(
    computeFare([line(0.1), line(0.2)], fees),
    {
      subtotal: 0.30,
      deliveryFee: 4.99,
      serviceFee: 1.50,
      smallOrderSurcharge: 2,
      total: 8.79,
    }
  );

  assert.equal(
    computeFare([line(1.005)], fees).subtotal,
    1.01
  );
});

test('R-PRC-01: configurable fees change totals', () => {
  const custom = {
    deliveryFee: 3,
    serviceFee: 0,
    smallOrderThreshold: 10,
    smallOrderSurcharge: 1,
  };

  assert.equal(computeFare([line(7)], custom).total, 11);
  assert.equal(computeFare([line(7)], fees).total, 15.49);
});

test('R-PRC-01: load pricing configuration', () => {
  assert.deepEqual(loadPricingFees(), fees);
});

test('R-PRC-01: invalid configuration is rejected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lechef-pricing-'));

  try {
    const file = join(dir, 'pricing.json');

    for (const invalid of [
      { ...fees, serviceFee: -1 },
      { ...fees, deliveryFee: 'free' },
      { ...fees, smallOrderThreshold: null },
      { ...fees, smallOrderSurcharge: undefined },
    ]) {
      writeFileSync(file, JSON.stringify(invalid));

      assert.throws(
        () => loadPricingFees(pathToFileURL(file)),
        /must be a finite number/
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('R-PRC-01: invalid order lines cannot be charged', () => {
  assert.throws(
    () => computeFare([], fees),
    /at least one/
  );

  for (const quantity of [-1, 0, 1.5, Number.NaN]) {
    assert.throws(
      () => computeFare([line(5, quantity)], fees),
      /positive whole number/
    );
  }

  for (const price of [
    -2,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ]) {
    assert.throws(
      () => computeFare([line(price)], fees),
      /Order line price/
    );
  }
});

// R-PRC-02 and R-PRC-03: Summary and ledger

test('R-PRC-02/03: delivery creates summary and one charge', () => {
  const { orders, pricing, deliver } = setup();
  const orderId = deliver();
  const summary = pricing.getSummary(customer, orderId);

  assert.equal(
    orders.getOrder(operator, orderId).status,
    'delivered'
  );
  assert.equal(summary.status, 'delivered');
  assert.equal(summary.orderId, orderId);
  assert.equal(summary.courierId, 1);
  assert.equal(summary.customerEmail, customer.email);
  assert.equal(summary.items[0].quantity, 2);
  assert.equal(summary.fare.subtotal, 25);
  assert.equal(summary.fare.total, 31.49);
  assert.ok(summary.deliveredAt);
  assert.match(summary.deliveryEventId, /^EVT-/);

  const ledger = pricing.listLedger(operator);

  assert.equal(ledger.length, 1);
  assert.deepEqual(
    [
      ledger[0].id,
      ledger[0].orderId,
      ledger[0].type,
      ledger[0].status,
      ledger[0].amount,
    ],
    [1, orderId, 'charge', 'delivered', 31.49]
  );
  assert.equal(ledger[0].recordedAt, summary.deliveredAt);
});

test('R-PRC-02: summary and history enforce user permissions', () => {
  const { pricing, deliver } = setup();
  const orderId = deliver();

  for (const actor of [
    customer,
    staff,
    courier,
    operator,
  ]) {
    assert.equal(
      pricing.getSummary(actor, orderId).orderId,
      orderId
    );
    assert.deepEqual(
      pricing.listHistory(actor).map(s => s.orderId),
      [orderId]
    );
  }

  for (const actor of [
    anotherCustomer,
    otherStaff,
    anotherCourier,
  ]) {
    assert.throws(
      () => pricing.getSummary(actor, orderId),
      /was not found/
    );
    assert.deepEqual(pricing.listHistory(actor), []);
  }
});

test('R-PRC-03: ledger entries are scoped by role', () => {
  const { pricing, dispatch, deliver } = setup();
  const first = deliver();
  dispatch.setDuty(courier, false);
  const second = deliver(anotherCustomer, anotherCourier);
  pricing.refund(operator, first);

  const orderIds = (actor: Actor) =>
    pricing.listLedger(actor).map(entry => entry.orderId);

  assert.deepEqual(orderIds(operator), [first, second, first]);
  assert.deepEqual(orderIds(customer), [first, first]);
  assert.deepEqual(orderIds(anotherCustomer), [second]);
  assert.deepEqual(orderIds(staff), [first, second, first]);
  assert.deepEqual(orderIds(otherStaff), []);
  assert.deepEqual(orderIds(courier), [first, first]);
  assert.deepEqual(orderIds(anotherCourier), [second]);
  assert.deepEqual(
    orderIds({ email: 'third@lechef.com', role: 'customer' }),
    []
  );
});

test('R-PRC-03: only operators see who recorded a ledger entry', () => {
  const { pricing, deliver } = setup();
  const orderId = deliver();
  pricing.refund(operator, orderId);

  assert.deepEqual(
    pricing.listLedger(operator).map(entry => entry.actorEmail),
    [customer.email, operator.email]
  );

  for (const actor of [customer, staff, courier]) {
    assert.deepEqual(
      pricing.listLedger(actor).map(entry => 'actorEmail' in entry),
      [false, false]
    );
  }
});

test('R-PRC-02/03: repeated delivery cannot double-charge', () => {
  const { pricing, deliver } = setup();
  const orderId = deliver();
  const summary = pricing.getSummary(operator, orderId);

  assert.throws(
    () => pricing.recordDelivery({
      orderId,
      restaurantId: summary.restaurantId,
      customerEmail: summary.customerEmail,
      courierId: summary.courierId,
      items: summary.items,
      deliveredAt: summary.deliveredAt,
      eventId: summary.deliveryEventId,
    }),
    /already has a pricing summary/
  );

  assert.equal(pricing.listLedger(operator).length, 1);
});

test('R-PRC-03: refund creates separate ledger entry', () => {
  const { pricing, orders, deliver } = setup();
  const orderId = deliver();

  for (const actor of [
    customer,
    staff,
    courier,
  ]) {
    assert.throws(
      () => pricing.refund(actor, orderId),
      /Only operators/
    );
  }

  const { summary, order } = pricing.refund(
    operator,
    orderId
  );

  assert.equal(order.status, 'refunded');
  assert.equal(
    orders.getOrder(operator, orderId).status,
    'refunded'
  );
  assert.equal(summary.status, 'refunded');
  assert.ok(summary.refundedAt);

  const ledger = pricing.listLedger(operator);

  assert.equal(ledger.length, 2);
  assert.deepEqual(
    ledger.map(e => [
      e.id,
      e.type,
      e.status,
      e.amount,
    ]),
    [
      [1, 'charge', 'delivered', 31.49],
      [2, 'refund', 'refunded', 31.49],
    ]
  );

  assert.equal(ledger[1].recordedAt, summary.refundedAt);

  assert.throws(
    () => pricing.refund(operator, orderId),
    /already refunded/
  );

  assert.equal(pricing.listLedger(operator).length, 2);
});

test('R-PRC-02/03: returned data cannot modify internal records', () => {
  const { pricing, deliver } = setup();
  const id = deliver();

  const summary = pricing.getSummary(customer, id);

  summary.items[0].quantity = 999;
  summary.fare.total = 999;

  const ledger = pricing.listLedger(operator);

  ledger[0].amount = 999;
  ledger[0].fare!.total = 999;

  assert.equal(
    pricing.getSummary(customer, id).items[0].quantity,
    2
  );
  assert.equal(
    pricing.getSummary(customer, id).fare.total,
    31.49
  );
  assert.equal(pricing.listLedger(operator)[0].amount, 31.49);
  assert.equal(
    pricing.listLedger(operator)[0].fare!.total,
    31.49
  );
});

test('R-PRC-03: only operator can reset pricing', () => {
  const { pricing, deliver } = setup();
  deliver();

  assert.throws(
    () => pricing.reset(customer),
    /Only operators/
  );

  assert.equal(pricing.listLedger(operator).length, 1);

  pricing.reset(operator);

  assert.deepEqual(pricing.listLedger(operator), []);
  assert.deepEqual(pricing.listHistory(operator), []);
});

test('a quote prices a cart with the PRC fees and records nothing', () => {
  const { pricing } = setup();

  const quote = pricing.quote('r1', [{ itemId: 'm1', quantity: 2 }]);

  assert.equal(quote.items[0].quantity, 2);
  assert.deepEqual(quote.fare, computeFare(quote.items, fees));
  assert.equal(quote.fare.total, 31.49);
  assert.deepEqual(pricing.listLedger(operator), []);
  assert.deepEqual(pricing.listHistory(operator), []);
});

test('a quote needs a known restaurant, known items and at least one line', () => {
  const { pricing } = setup();

  assert.throws(() => pricing.quote('r9', [{ itemId: 'm1' }]), /Restaurant not found/);
  assert.throws(() => pricing.quote('r1', [{ itemId: 'nope' }]), /was not found/);
  assert.throws(() => pricing.quote('r1', []), /at least one order line/);
  assert.throws(() => pricing.quote('r1', [{ itemId: 'm1', quantity: 0 }]), /positive whole number/);
});
