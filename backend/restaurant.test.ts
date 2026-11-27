import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CatalogStore, type Restaurant } from './restaurant.ts';

const seed = (): Restaurant[] => [
  { id: 'r1', name: 'One', type: 'fine_dining', status: 'open', position: { lat: 45.5, lng: -73.5 }, staffEmails: ['a@lechef.com'], menu: [] },
  { id: 'r2', name: 'Two', type: 'fine_dining', status: 'open', position: { lat: 45.6, lng: -73.6 }, staffEmails: [], menu: [] },
];

test('a created restaurant gets the next id, is open, has an empty menu and several staff', () => {
  const store = new CatalogStore(seed());
  const created = store.addRestaurant('  Three ', { lat: 45.52, lng: -73.58 }, ['B@lechef.com', 'c@lechef.com']);
  assert.equal(created.id, 'r3');
  assert.equal(created.name, 'Three');
  assert.equal(created.status, 'open');
  assert.deepEqual(created.menu, []);
  assert.deepEqual(created.staffEmails, ['b@lechef.com', 'c@lechef.com']);
  assert.equal(store.findRestaurantByStaff('c@lechef.com')?.id, 'r3');
  assert.equal(store.addRestaurant('Four', { lat: 45.5, lng: -73.5 }, []).id, 'r4');
  store.reset();
  assert.equal(store.listRestaurants().length, 2);
});

test('creating a restaurant needs a name and a valid position', () => {
  const store = new CatalogStore(seed());
  assert.throws(() => store.addRestaurant('  ', { lat: 45, lng: -73 }, []), /name is required/);
  assert.throws(() => store.addRestaurant('X', { lat: 91, lng: -73 }, []), /valid location/);
  assert.throws(() => store.addRestaurant('X', { lat: 45, lng: 'a' as unknown as number }, []), /valid location/);
  assert.equal(store.listRestaurants().length, 2);
});
