// the order api routes. these get registered in server.ts AFTER the login middleware,
// so every route here already has the logged in user in res.locals.user
//
// GET  /api/orders             orders you're allowed to see
// POST /api/orders             place an order (customer), body: { itemName, quantity } or { restaurantId, items }
// GET  /api/orders/:id         one order + its events
// GET  /api/orders/:id/events  events of one order (R-ORD-05)
// PUT  /api/orders/:id/status  change the status, body: { status, reason? }
// GET  /api/queue              preparation queue per restaurant (restaurant / operator)
// GET  /api/events             all events you're allowed to see
// POST /api/orders/reset       go back to the starting state (operator)

import type { Express, Request, Response } from 'express';
import { readFileSync } from 'node:fs';
import { SeedCatalog, type Restaurant } from './catalog.ts';
import { OrderService, type Actor } from './order-service.ts';
import { OrderError } from './order-states.ts';

export function createOrderService(): OrderService {
  const restaurants = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8')) as Restaurant[];
  return new OrderService(new SeedCatalog(restaurants));
}

// runs the command and sends back the result. if a rule is broken we send 400 { error },
// same as the REG part does, so the dashboard console can show it
function handle(command: (req: Request, actor: Actor) => unknown, successStatus = 200) {
  return (req: Request, res: Response) => {
    try {
      res.status(successStatus).json(command(req, res.locals.user as Actor));
    } catch (error) {
      if (error instanceof OrderError) { res.status(400).json({ error: error.message }); return; }
      console.error(error);
      res.status(500).json({ error: 'Unexpected server error.' });
    }
  };
}

export function registerOrderRoutes(app: Express, orders: OrderService = createOrderService()): OrderService {
  app.get('/api/orders', handle((_req, actor) => orders.listOrders(actor)));
  app.post('/api/orders', handle((req, actor) => orders.placeOrder(actor, req.body ?? {}), 201));
  app.post('/api/orders/reset', handle((_req, actor) => orders.reset(actor)));
  app.get('/api/orders/:id', handle((req, actor) => orders.getOrder(actor, Number(req.params.id))));
  app.get('/api/orders/:id/events', handle((req, actor) => orders.getOrderEvents(actor, Number(req.params.id))));
  app.put('/api/orders/:id/status', handle((req, actor) =>
    orders.changeStatus(actor, Number(req.params.id), req.body?.status, req.body?.reason)));
  app.get('/api/queue', handle((_req, actor) => orders.queueSummary(actor)));
  app.get('/api/events', handle((_req, actor) => orders.listEvents(actor)));
  return orders;
}
