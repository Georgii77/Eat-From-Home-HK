import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeedCatalog, type Restaurant } from './catalog.ts';
import { OrderService, type Actor } from './order-service.ts';

const owner: Actor = { email: 'owner@example.com', role: 'customer' };
const other: Actor = { email: 'other@example.com', role: 'customer' };
const staff: Actor = { email: 'staff@example.com', role: 'restaurant' };
const operator: Actor = { email: 'operator@example.com', role: 'operator' };
const courier: Actor = { email: 'courier@example.com', role: 'courier' };

function setup() {
  const restaurants: Restaurant[] = [{ id: 'r1', name: 'Restaurant', status: 'open', staffEmails: [staff.email], menu: [{ id: 'm1', name: 'Meal', price: 10, status: 'available' }] }];
  const service = new OrderService(new SeedCatalog(restaurants));
  const { id } = service.placeOrder(owner, { itemName: 'Meal' });
  return { service, id };
}

test('only the owner or operator can cancel a placed order', () => {
  const { service, id } = setup();
  assert.throws(() => service.changeStatus(other, id, 'cancelled'), /not found/);
  assert.throws(() => service.changeStatus(staff, id, 'cancelled'), /Only the customer/);
  assert.equal(service.changeStatus(owner, id, 'cancelled').status, 'cancelled');
  const next = setup();
  assert.equal(next.service.changeStatus(operator, next.id, 'cancelled').status, 'cancelled');
});

test('customer cancellation after acceptance is rejected without a new event', () => {
  const { service, id } = setup();
  service.changeStatus(staff, id, 'accepted');
  assert.throws(() => service.changeStatus(owner, id, 'cancelled'), /only cancel.*placed/);
  assert.equal(service.getOrder(owner, id).status, 'accepted');
  assert.equal(service.getOrderEvents(owner, id).length, 2);
});

test('restaurant status changes enforce role and order visibility', () => {
  const { service, id } = setup();
  assert.throws(() => service.changeStatus(operator, id, 'accepted'), /Operators cannot/);
  assert.throws(() => service.changeStatus(owner, id, 'accepted'), /Only restaurant staff/);
  assert.throws(() => service.changeStatus(courier, id, 'accepted'), /not found/);
  assert.equal(service.changeStatus(staff, id, 'accepted').status, 'accepted');
});

test('order reads enforce role visibility across the delivery lifecycle', () => {
  const { service, id } = setup();
  assert.equal(service.getOrder(owner, id).id, id);
  assert.equal(service.getOrder(staff, id).id, id);
  assert.equal(service.getOrder(operator, id).id, id);
  assert.throws(() => service.getOrder(other, id), /not found/);
  assert.throws(() => service.getOrder(courier, id), /not found/);
  for (const status of ['accepted', 'preparing', 'ready']) service.changeStatus(staff, id, status);
  assert.equal(service.getOrder(courier, id).status, 'ready');
  service.confirmPickup(courier, id);
  assert.equal(service.getOrder(courier, id).status, 'picked_up');
  service.confirmDelivery(courier, id);
  assert.throws(() => service.getOrder(courier, id), /not found/);
  assert.equal(service.getOrder(owner, id).status, 'delivered');
  assert.deepEqual(service.listOrders(other), []);
  assert.equal(service.listOrders(operator).length, 1);
});
