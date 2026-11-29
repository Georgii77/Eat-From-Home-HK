import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { readFileSync } from 'node:fs';
import { RegService, type NewUser } from './reg.ts';
import { registerOrderRoutes } from './ord/order-routes.ts';
import { OrderService, type Actor } from './ord/order-service.ts';
import { registerDispatchRoutes } from './dlv/dispatch-routes.ts';
import { createDispatchService, isValidPosition } from './dlv/dispatch-service.ts';
import { HandoffService } from './dlv/handoff-service.ts';
import { registerHandoffRoutes } from './dlv/handoff-routes.ts';
import type { CourierSeed } from './dlv/dispatch-service.ts';
import { PricingService } from './prc/pricing-service.ts';
import { registerPricingRoutes } from './prc/pricing-routes.ts';
import { registerDashRoutes } from './dash/map-routes.ts';
import { DashService } from './dash/map-service.ts';
import { getDb } from './db.ts';
import { ReviewService } from './rvw/review-service.ts';
import { registerReviewRoutes } from './rvw/review-routes.ts';
import {
  CatalogStore,
  createGuardedRestaurantService,
  type Position,
  type Restaurant,
} from './restaurant.ts';
const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url), 'utf8')) as NewUser[];
const restaurants = JSON.parse(readFileSync(new URL('./restaurants.json', import.meta.url), 'utf8')) as Restaurant[];
const courierSeeds = JSON.parse(readFileSync(new URL('./dlv/couriers.json', import.meta.url), 'utf8')) as CourierSeed[];
const reg = new RegService(users);
const catalog = new CatalogStore(restaurants);
const dispatch = createDispatchService(catalog);
const courierIdByEmail = new Map(courierSeeds.map(courier => [courier.email.toLowerCase(), courier.id]));
const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/db', async (_req, res) => {
  try {
    const { error, count } = await getDb().from('account').select('*', { count: 'exact', head: true });
    if (error) throw error;
    res.json({ ok: true, accounts: count ?? 0 });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

function registerAccount(body: { name: string; email: string; password: string; role?: string; position?: Position }) {
  const { position } = body;
  if (body.role === 'courier' && !isValidPosition(position)) throw new Error('Courier needs a valid lat/lng position.');
  const user = reg.register(body.name, body.email, body.password, body.role);
  if (user.role === 'courier') {
    courierIdByEmail.set(user.email, dispatch.addCourier(user.email, position as Position));
  }
  return user;
}

app.post('/api/register', (req, res) => {
  try {
    res.status(201).json(registerAccount(req.body));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/login', (req, res) => {
  try {
    res.json(reg.login(req.body.email, req.body.password));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.use('/api', (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '') || '';
  const user = reg.getUser(token);
  if (!user) {
    res.status(400).json({ error: 'Please log in.' });
    return;
  }
  res.locals.token = token;
  res.locals.user = user;
  res.locals.restaurants = createGuardedRestaurantService(catalog, user);
  next();
});

app.get('/api/profile', (_req, res) => res.json(res.locals.user));

app.put('/api/profile', (req, res) => {
  try {
    res.json(reg.changeName(res.locals.token, req.body.name));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/logout', (_req, res) => {
  reg.logout(res.locals.token);
  res.json({ message: 'Logged out.' });
});

app.post('/api/couriers', (req, res) => {
  try {
    if (res.locals.user.role !== 'operator') throw new Error('Only operators can register couriers.');
    res.status(201).json(registerAccount({ ...req.body, role: 'courier' }));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/users', (req, res) => {
  try {
    res.status(201).json(reg.addStaff(res.locals.token, req.body));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.get('/api/restaurants', (_req, res) => {
  res.json(res.locals.restaurants.list());
});

app.get('/api/restaurants/:id', (req, res) => {
  try {
    res.json(res.locals.restaurants.get(req.params.id));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.get('/api/menu', (req, res) => {
  try {
    const restaurantId = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
    res.json(res.locals.restaurants.browseMenu(restaurantId));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/restaurants', (req, res) => {
  try {
    if (res.locals.user.role !== 'operator') throw new Error('Only operators can create restaurants.');
    const staffEmails: string[] = Array.isArray(req.body.staffEmails) ? req.body.staffEmails : [];
    for (const email of staffEmails) {
      if (typeof email !== 'string' || reg.roleOf(email) !== 'restaurant') {
        throw new Error(`${email} is not a restaurant account.`);
      }
    }
    res.status(201).json(catalog.addRestaurant(req.body.name, req.body.position, staffEmails));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.post('/api/restaurants/:id/menu', (req, res) => {
  try {
    const item = res.locals.restaurants.addItem(req.params.id, req.body.name, Number(req.body.price));
    res.status(201).json(item);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.put('/api/restaurants/:id/menu/:itemId', (req, res) => {
  try {
    const price = req.body.price === undefined ? undefined : Number(req.body.price);
    res.json(res.locals.restaurants.editItem(req.params.id, req.params.itemId, req.body.name, price));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.put('/api/restaurants/:id/menu/:itemId/status', (req, res) => {
  try {
    res.json(res.locals.restaurants.setItemStatus(req.params.id, req.params.itemId, req.body.status));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.put('/api/restaurants/:id/status', (req, res) => {
  try {
    res.json(res.locals.restaurants.setRestaurantStatus(req.params.id, req.body.status));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

// here im basically sharing the live restaurant catalog so dispatch uses the same seeded positions as the ui
const orders = new OrderService(catalog);
const pricing = new PricingService(catalog, orders, courierIdByEmail);
const reviews = new ReviewService(catalog, orders, pricing);

function resetModuleData(actor: Actor) {
  pricing.reset(actor);
  reviews.reset(actor);
}

registerOrderRoutes(
  app,
  orders,
  event => dispatch.orderReady(event),  // basically a ready order becomes eligible for dispatch immediately after the order update succeeds
  actor => {
    dispatch.reset(actor);
    resetModuleData(actor);
  },
);
registerDispatchRoutes(app, dispatch);

// pickup / delivery by the courier + operator reassignment (DLV member 3)
const handoffs = new HandoffService(orders, dispatch);
handoffs.onDelivered(event => pricing.recordDelivery(event));
registerHandoffRoutes(app, handoffs);
registerPricingRoutes(app, pricing);
registerReviewRoutes(app, reviews);

// dashboard: map data and Reset (also clears PRC so demo Reset is a full wipe)
const dash = new DashService(
  catalog,
  orders,
  dispatch,
  email => reg.addressOf(email),
  resetModuleData,
);
registerDashRoutes(app, dash);

// customers set their delivery address, but not while one of their orders is active
app.put('/api/profile/address', (req, res) => {
  try {
    dash.assertCanChangeAddress(res.locals.user);
    res.json(reg.setAddress(res.locals.token, req.body));
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

app.listen(8080, '0.0.0.0', () => console.log('LeChef REG: http://0.0.0.0:8080'));
