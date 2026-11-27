// GET  /api/prc/fees                    fee from pricing.json 
// GET  /api/prc/history                order summaries
// GET  /api/prc/orders/:orderId/summary summary
// GET  /api/prc/ledger                  ledger entries the user may see
// POST /api/prc/orders/:orderId/refund  operator refund of delivered order

import type { Express, Request, Response } from 'express';
import type { Actor } from '../ord/order-service.ts';
import { OrderError } from '../ord/order-states.ts';
import { PricingService, PrcError } from './pricing-service.ts';

function handle(command: (req: Request, actor: Actor) => unknown, successStatus = 200) {
  return (req: Request, res: Response) => {
    try {
      res.status(successStatus).json(command(req, res.locals.user as Actor));
    } catch (error) {
      if (error instanceof PrcError || error instanceof OrderError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error(error);
      res.status(500).json({ error: 'Unexpected server error.' });
    }
  };
}

export function registerPricingRoutes(app: Express, pricing: PricingService): void {
  app.get('/api/prc/fees', handle((_req, _actor) => pricing.getFees()));

  app.post('/api/prc/quote', handle(req =>
    pricing.quote(req.body?.restaurantId, req.body?.items ?? [])));

  app.get('/api/prc/history', handle((_req, actor) => pricing.listHistory(actor)));

  app.get('/api/prc/orders/:orderId/summary', handle((req, actor) =>
    pricing.getSummary(actor, Number(req.params.orderId))));

  app.get('/api/prc/ledger', handle((_req, actor) => pricing.listLedger(actor)));

  app.post('/api/prc/orders/:orderId/refund', handle((req, actor) =>
    pricing.refund(actor, Number(req.params.orderId))));
}
