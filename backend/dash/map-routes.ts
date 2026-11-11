import type { Express, Request, Response } from "express";
import type { Actor } from "../ord/order-service.ts";
import { DashError, DashService } from "./map-service.ts";

// if rule error then return 400, if unexpected error then return 500,
function handle(command: (req: Request, actor: Actor) => unknown) {
  return (req: Request, res: Response) => {
    try {
      res.json(command(req, res.locals.user as Actor));
    } catch (error) {
      if (error instanceof DashError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error(error);
      res.status(500).json({ error: "Unexpected server error." });
    }
  };
}

export function registerDashRoutes(app: Express, dash: DashService): void {
  app.get(
    "/api/dash/map",
    handle((_req, actor) => dash.mapView(actor)),
  );
  app.post(
    "/api/dash/reset",
    handle((_req, actor) => dash.reset(actor)),
  );
}
