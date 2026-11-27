import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeedCatalog, type Restaurant } from '../ord/catalog.ts';
import { OrderService, type Actor } from '../ord/order-service.ts';
import { PricingService } from '../prc/pricing-service.ts';
import { ReviewService } from './review-service.ts';

const customer: Actor = { email: 'customer@lechef.com', role: 'customer' };
const otherCustomer: Actor = { email: 'other@lechef.com', role: 'customer' };
const staff: Actor = { email: 'restaurant@lechef.com', role: 'restaurant' };
const courier: Actor = { email: 'courier@lechef.com', role: 'courier' };
const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };

function createFixture() {
  // basically creates a tiny catalog order setup used by all rvw tests
  // without this fixture each test would need lots of repeated setup
  const catalog = new SeedCatalog([{
    id: 'r1',
    name: 'LeChef Downtown',
    status: 'open',
    staffEmails: ['restaurant@lechef.com'],
    menu: [{ id: 'm1', name: 'Filet Mignon', price: 55, status: 'available' }],
  } satisfies Restaurant]);
  const orders = new OrderService(catalog);
  const pricing = new PricingService(catalog, orders, new Map());
  const reviews = new ReviewService(catalog, orders, pricing);
  let eventNumber = 1;

  function deliver(actor: Actor) {
    const order = orders.placeOrder(actor, { restaurantId: 'r1', items: [{ itemId: 'm1' }] });
    orders.changeStatus(staff, order.id, 'accepted');
    orders.changeStatus(staff, order.id, 'preparing');
    orders.changeStatus(staff, order.id, 'ready');
    orders.confirmPickup(courier, order.id);
    const delivered = orders.confirmDelivery(courier, order.id);
    pricing.recordDelivery({
      orderId: order.id,
      restaurantId: order.restaurantId,
      customerEmail: actor.email,
      courierId: 7,
      items: order.items,
      deliveredAt: delivered.updatedAt,
      eventId: `EVT-${eventNumber++}`,
    });
    return order.id;
  }

  return { catalog, orders, reviews, deliver };
}

test('one customer can submit one restaurant and courier rating for their delivered order', () => {
  // this here proves the main happy path and duplicate protection
  const { reviews, deliver } = createFixture();
  const orderId = deliver(customer);

  const rating = reviews.submitRating(customer, orderId, 5, 4);

  assert.deepEqual(
    { orderId: rating.orderId, restaurantRating: rating.restaurantRating, courierRating: rating.courierRating },
    { orderId, restaurantRating: 5, courierRating: 4 },
  );
  assert.equal('customerEmail' in rating, false);
  assert.throws(() => reviews.submitRating(customer, orderId, 5, 4), /already been rated/);
});

test('ratings are refused for another customer order or before delivery', () => {
  // basically checks that ownership and the delivered status are enforced
  const { orders, reviews, deliver } = createFixture();
  const ownedOrderId = deliver(customer);
  const otherOrderId = deliver(otherCustomer);
  const placedOrderId = orders.placeOrder(customer, { restaurantId: 'r1', items: [{ itemId: 'm1' }] }).id;

  assert.throws(() => reviews.submitRating(otherCustomer, ownedOrderId, 5, 5), /not found/);
  assert.throws(() => reviews.submitRating(customer, otherOrderId, 5, 5), /not found/);
  assert.throws(() => reviews.submitRating(customer, placedOrderId, 5, 5), /delivered/);
  assert.throws(() => reviews.submitRating(staff, ownedOrderId, 5, 5), /Only customers/);
});

test('ratings must be whole numbers from one through five', () => {
  // basically checks all bad score shapes before the review is stored
  const { reviews, deliver } = createFixture();
  const orderId = deliver(customer);

  for (const value of [0, 6, 2.5, '5']) {
    assert.throws(() => reviews.submitRating(customer, orderId, value, 4), /whole number from 1 to 5/);
  }
  assert.throws(() => reviews.submitRating(customer, orderId, 4, undefined), /whole number from 1 to 5/);
  assert.equal(reviews.listMyRatings(customer).length, 0);
});

test('restaurant average uses restaurant scores and reports an empty average before reviews', () => {
  // basically checks empty averages and averaging only one restaurants restaurant scores
  const { reviews, deliver } = createFixture();
  const firstOrder = deliver(customer);
  const secondOrder = deliver(otherCustomer);

  assert.deepEqual(reviews.restaurantRating('r1'), {
    restaurantId: 'r1',
    averageRating: null,
    ratingCount: 0,
  });
  reviews.submitRating(customer, firstOrder, 5, 1);
  reviews.submitRating(otherCustomer, secondOrder, 3, 5);

  assert.deepEqual(reviews.restaurantRating('r1'), {
    restaurantId: 'r1',
    averageRating: 4,
    ratingCount: 2,
  });
  assert.deepEqual(reviews.listMyRatings(customer).map(rating => rating.orderId), [firstOrder]);
  assert.throws(() => reviews.restaurantRating('unknown'), /Restaurant not found/);
});

test('operator reset clears ratings', () => {
  // basically checks the reset permission and that saved reviews really disappear
  const { reviews, deliver } = createFixture();
  const orderId = deliver(customer);
  reviews.submitRating(customer, orderId, 5, 4);

  assert.throws(() => reviews.reset(staff), /Only operators/);
  reviews.reset(operator);
  assert.deepEqual(reviews.restaurantRating('r1'), {
    restaurantId: 'r1',
    averageRating: null,
    ratingCount: 0,
  });
  assert.deepEqual(reviews.listMyRatings(customer), []);
});
