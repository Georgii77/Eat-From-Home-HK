import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RegService, type NewUser } from './reg.ts';

// HOW TO RUN: from `backend/`, run `npx tsx --test reg.test.ts`

const home = { text: '1 Test Street', lat: 45.52, lng: -73.59 };
const seed: NewUser[] = [
  { name: 'Customer', email: 'customer@lechef.com', password: 'pass12345', role: 'customer', address: home },
  { name: 'Courier', email: 'courier@lechef.com', password: 'pass12345', role: 'courier' },
];

test('a seeded customer address is part of the profile and can be looked up', () => {
  const reg = new RegService(seed);
  const { token, user } = reg.login('customer@lechef.com', 'pass12345');
  assert.deepEqual(user.address, home);
  assert.deepEqual(reg.getUser(token)?.address, home);
  assert.deepEqual(reg.addressOf('Customer@lechef.com'), home);
});

test('a newly registered customer has no address until they set one', () => {
  const reg = new RegService(seed);
  reg.register('New', 'new@lechef.com', 'pass12345');
  const { token, user } = reg.login('new@lechef.com', 'pass12345');
  assert.equal(user.address, undefined);
  const updated = reg.setAddress(token, { text: '  2 Other Street ', lat: 45.5, lng: -73.6 });
  assert.deepEqual(updated.address, { text: '2 Other Street', lat: 45.5, lng: -73.6 });
});

test('address rules: needs text and a real location, customers only', () => {
  const reg = new RegService(seed);
  const customerToken = reg.login('customer@lechef.com', 'pass12345').token;
  assert.throws(() => reg.setAddress(customerToken, { text: '', lat: 45, lng: -73 }), /delivery address/);
  assert.throws(() => reg.setAddress(customerToken, { text: 'x', lat: 91, lng: -73 }), /valid location/);
  assert.throws(() => reg.setAddress(customerToken, { text: 'x', lat: 'a', lng: -73 }), /valid location/);
  const courierToken = reg.login('courier@lechef.com', 'pass12345').token;
  assert.throws(() => reg.setAddress(courierToken, home), /Only customers/);
  assert.deepEqual(reg.addressOf('customer@lechef.com'), home); // failed attempts changed nothing
});

test('roleOf finds the role of an existing account only', () => {
  const reg = new RegService(seed);
  assert.equal(reg.roleOf('Courier@lechef.com'), 'courier');
  assert.equal(reg.roleOf('nobody@lechef.com'), undefined);
});

test('register can create any of the four roles and defaults to customer', () => {
  const reg = new RegService(seed);
  assert.equal(reg.register('R', 'r@lechef.com', 'pass12345', 'restaurant').role, 'restaurant');
  assert.equal(reg.register('O', 'o@lechef.com', 'pass12345', 'operator').role, 'operator');
  assert.equal(reg.register('C', 'c@lechef.com', 'pass12345').role, 'customer');
  assert.equal(reg.login('o@lechef.com', 'pass12345').user.role, 'operator');
  assert.throws(() => reg.register('X', 'x@lechef.com', 'pass12345', 'admin'), /Invalid role/);
});
