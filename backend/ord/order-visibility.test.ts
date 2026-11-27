import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SeedCatalog, type Restaurant } from './catalog.ts';
import { OrderService, type Actor } from './order-service.ts';

const owner: Actor = { email: 'owner@lechef.com', role: 'customer' };
const otherCustomer: Actor = { email: 'other@lechef.com', role: 'customer' };
const staff: Actor = { email: 'staff@lechef.com', role: 'restaurant' };
const otherStaff: Actor = { email: 'staff2@lechef.com', role: 'restaurant' };
const operator: Actor = { email: 'operator@lechef.com', role: 'operator' };
const courier: Actor = { email: 'courier@lechef.com', role: 'courier' };

function setup() {
  const restaurants: Restaurant[] = [
    { id: 'r1', name: 'First', status: 'open', staffEmails: ['staff@lechef.com'],
      menu: [{ id: 'm1', name: 'Soup', price: 10, status: 'available' }] },
    { id: 'r2', name: 'Second', status: 'open', staffEmails: ['staff2@lechef.com'],
      menu: [{ id: 'm2', name: 'Bread', price: 4, status: 'available' }] },
  ];
  const service = new OrderService(new SeedCatalog(restaurants));
  const id = service.placeOrder(owner, { restaurantId: 'r1', items: [{ itemId: 'm1', quantity: 1 }] }).id;
  return { service, id };
}

function ids(list: Array<{ id: number }>) {
  return list.map(order => order.id);
}

test('operators see every order, customers only their own', () => {
  const { service, id } = setup();
  const second = service.placeOrder(otherCustomer, { restaurantId: 'r2', items: [{ itemId: 'm2', quantity: 1 }] }).id;
  assert.deepEqual(ids(service.listOrders(operator)), [id, second]);
  assert.deepEqual(ids(service.listOrders(owner)), [id]);
  assert.deepEqual(ids(service.listOrders(otherCustomer)), [second]);
  assert.equal(service.getOrder(owner, id).id, id);
  assert.throws(() => service.getOrder(otherCustomer, id), /Order #1 was not found/);
});

test('customer ownership is an exact email match', () => {
  const { service, id } = setup();
  const upper: Actor = { email: 'OWNER@lechef.com', role: 'customer' };
  assert.deepEqual(service.listOrders(upper), []);
  assert.throws(() => service.getOrder(upper, id), /not found/);
});

test('restaurant staff see only orders of their own restaurant, matched case-insensitively', () => {
  const { service, id } = setup();
  assert.deepEqual(ids(service.listOrders(staff)), [id]);
  assert.deepEqual(service.listOrders(otherStaff), []);
  const upperStaff: Actor = { email: 'STAFF@lechef.com', role: 'restaurant' };
  assert.equal(service.getOrder(upperStaff, id).id, id);
  assert.throws(() => service.getOrder(otherStaff, id), /not found/);
  const unknownStaff: Actor = { email: 'nobody@lechef.com', role: 'restaurant' };
  assert.throws(() => service.getOrder(unknownStaff, id), /not found/);
});

test('couriers see an order only while it is ready or picked up', () => {
  const { service, id } = setup();
  assert.deepEqual(service.listOrders(courier), []);
  assert.throws(() => service.getOrder(courier, id), /not found/);
  service.changeStatus(staff, id, 'accepted');
  service.changeStatus(staff, id, 'preparing');
  assert.throws(() => service.getOrder(courier, id), /not found/);
  service.changeStatus(staff, id, 'ready');
  assert.equal(service.getOrder(courier, id).status, 'ready');
  service.confirmPickup(courier, id);
  assert.equal(service.getOrder(courier, id).status, 'picked_up');
  service.confirmDelivery(courier, id);
  assert.deepEqual(service.listOrders(courier), []);
  assert.throws(() => service.getOrder(courier, id), /not found/);
  assert.equal(service.getOrder(owner, id).status, 'delivered');
});

test('event reads follow the same visibility', () => {
  const { service, id } = setup();
  service.changeStatus(staff, id, 'accepted');
  assert.equal(service.getOrderEvents(owner, id).length, 2);
  assert.throws(() => service.getOrderEvents(otherCustomer, id), /not found/);
  assert.equal(service.listEvents(operator).length, 2);
  assert.equal(service.listEvents(staff).length, 2);
  assert.deepEqual(service.listEvents(otherStaff), []);
  assert.deepEqual(service.listEvents(otherCustomer), []);
  assert.deepEqual(service.listEvents(courier), []);
  service.changeStatus(staff, id, 'preparing');
  service.changeStatus(staff, id, 'ready');
  assert.equal(service.listEvents(courier).length, 4);
});

test('status changes on an order the actor cannot see report it as not found', () => {
  const { service, id } = setup();
  assert.throws(() => service.changeStatus(otherCustomer, id, 'cancelled'), /Order #1 was not found/);
  assert.throws(() => service.changeStatus(otherStaff, id, 'accepted'), /Order #1 was not found/);
  assert.throws(() => service.changeStatus(courier, id, 'accepted'), /Order #1 was not found/);
  assert.throws(() => service.changeStatus(owner, 99, 'cancelled'), /Order #99 was not found/);
  assert.throws(() => service.getOrder(owner, Number.NaN), /Order id must be a number/);
});
