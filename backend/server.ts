import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { readFileSync } from 'node:fs';
import { RegService, type NewUser } from './reg.ts';
import { registerOrderRoutes } from './ord/order-routes.ts';
import { OrderService } from './ord/order-service.ts';
import { registerDispatchRoutes } from './dlv/dispatch-routes.ts';
import { createDispatchService } from './dlv/dispatch-service.ts';
import { HandoffService } from './dlv/handoff-service.ts';
import { registerHandoffRoutes } from './dlv/handoff-routes.ts';
import type { CourierSeed } from './dlv/dispatch-service.ts';
import { PricingService } from './prc/pricing-service.ts';
import { registerPricingRoutes } from './prc/pricing-routes.ts';
import { registerDashRoutes } from './dash/map-routes.ts';
import { DashService } from './dash/map-service.ts';
import { getDb } from './db.ts';
// these imports for the rvw module so the server can create it and expose its routes to then use the review code
import { ReviewService } from './rvw/review-service.ts';
import { registerReviewRoutes } from './rvw/review-routes.ts';
import {
  CatalogStore,
  createGuardedRestaurantService,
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

app.post('/api/register', (req, res) => {
  try {
    const user = reg.register(req.body.name, req.body.email, req.body.password, req.body.role);
    if (user.role === 'courier') {
      courierIdByEmail.set(user.email, dispatch.addCourier(user.email));
    }
    res.status(201).json(user);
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
// this creates the review service once and gives it the order and pricing data it needs
// we basically need this shared service becuase otherwise there is nowhere in the running server to store and check reviews
const reviews = new ReviewService(catalog, orders, pricing);

registerOrderRoutes(
  app,
  orders,
  event => dispatch.orderReady(event),  // basically a ready order becomes eligible for dispatch immediately after the order update succeeds
  actor => {
    dispatch.reset(actor);
    pricing.reset(actor);
    // this clears submitted ratings too when a demo reset happens
    // without this, old reviews can stay visible after reset because they are stored separately
    reviews.reset(actor);
  },
);
registerDispatchRoutes(app, dispatch);

// pickup / delivery by the courier + operator reassignment (DLV member 3)
const handoffs = new HandoffService(orders, dispatch);
handoffs.onDelivered(event => pricing.recordDelivery(event));
registerHandoffRoutes(app, handoffs);
registerPricingRoutes(app, pricing);
// here it attaches the rvw api paths to the running express app
// we need this so that the frontend would have a working endpoint for ratings or averages
registerReviewRoutes(app, reviews);

// dashboard: map data and Reset (also clears PRC and RVW data)
const dash = new DashService(
  catalog,
  orders,
  dispatch,
  email => reg.addressOf(email),
  actor => {
    pricing.reset(actor);
    // basically make the dashboard reset clear ratings along with pricing
    reviews.reset(actor);
  },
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

app.listen(8080, () => console.log('LeChef REG: http://localhost:8080'));
