// routes for the courier handoffs and the operator reassignment.
// registered after the login middleware like the others, so res.locals.user is always set.
//
// POST /api/dlv/orders/:orderId/pickup    courier confirms pickup at the restaurant
// POST /api/dlv/orders/:orderId/deliver   courier confirms delivery to the customer
// POST /api/dlv/orders/:orderId/reassign  operator reassigns a stalled order (before pickup)

import type { Express, Request, Response } from 'express';
import type { Actor } from '../ord/order-service.ts';
import { OrderError } from '../ord/order-states.ts';
import { DlvError } from './dispatch-service.ts';
import type { HandoffService } from './handoff-service.ts';

// same error format as ORD and dispatch: broken rules -> 400 { error }
function handle(command: (req: Request, actor: Actor) => unknown) {
  return (req: Request, res: Response) => {
    try {
      res.json(command(req, res.locals.user as Actor));
    } catch (error) {
      if (error instanceof DlvError || error instanceof OrderError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error(error);
      res.status(500).json({ error: 'Unexpected server error.' });
    }
  };
}

export function registerHandoffRoutes(app: Express, handoffs: HandoffService): void {
  app.post('/api/dlv/orders/:orderId/pickup', handle((req, actor) =>
    handoffs.confirmPickup(actor, Number(req.params.orderId))));

  app.post('/api/dlv/orders/:orderId/deliver', handle((req, actor) =>
    handoffs.confirmDelivery(actor, Number(req.params.orderId))));

  app.post('/api/dlv/orders/:orderId/reassign', handle((req, actor) =>
    handoffs.reassign(actor, Number(req.params.orderId))));
}
