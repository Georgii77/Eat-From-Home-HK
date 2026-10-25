import type { Express, Request, Response } from 'express';
import type { Actor } from '../ord/order-service.ts';
import { DispatchService, DlvError } from './dispatch-service.ts';

// this function matches the existing ORD API error convention while at the same tiem reporting unexpected failures  
function handle(command: (req: Request, actor: Actor) => unknown) {
  return (req: Request, res: Response) => {
    try {
      res.json(command(req, res.locals.user as Actor));
    } catch (error) {
      if (error instanceof DlvError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error(error);
      res.status(500).json({ error: 'Unexpected server error.' });
    }
  };
}

export function registerDispatchRoutes(app: Express, dispatch: DispatchService): void {
  // this returns this courier's state and any pending offer for the logged-in courier account
  app.get('/api/dlv/courier', handle((req, actor) => 
    dispatch.getCourier(actor)));

  // this basically lets aa courier go online or offline 
  app.put('/api/dlv/courier/duty', handle((req, actor) =>
    dispatch.setDuty(actor, req.body?.onDuty)));

  // a courier who received this offer can accept it (which is done throuh this api call)
  app.post('/api/dlv/offers/:orderId/accept', handle((req, actor) =>
    dispatch.acceptOffer(actor, Number(req.params.orderId))));

  // this is for delcine an offer (decline returns the order to the queue and sets that courier off duty)
  app.post('/api/dlv/offers/:orderId/decline', handle((req, actor) =>
    dispatch.declineOffer(actor, Number(req.params.orderId))));

  // thsi is to inspect the list of queued orders, which can be viewed by no other roles than operatorss
  app.get('/api/dlv/dispatch-queue', handle((req, actor) =>
    dispatch.listQueuedOrders(actor)));
}
