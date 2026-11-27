import type { Express, Request, Response } from 'express';
import type { Actor } from '../ord/order-service.ts';
import { OrderError } from '../ord/order-states.ts';
import { PrcError } from '../prc/pricing-service.ts';
import { ReviewError, ReviewService } from './review-service.ts';

function handle(command: (req: Request, actor: Actor) => unknown, successStatus = 200) {
  return (req: Request, res: Response) => {
    try {
      res.status(successStatus).json(command(req, res.locals.user as Actor));
    } catch (error) {
      // basically turns known review and order errors into a useful 400 response
      if (error instanceof ReviewError || error instanceof OrderError || error instanceof PrcError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error(error);
      res.status(500).json({ error: 'Unexpected server error.' });
    }
  };
}

export function registerReviewRoutes(app: Express, reviews: ReviewService): void {
  // basically lets the logged in customer fetch only the ratings it submitted
  // we need this so the orders screen can mark submitted reviews
  app.get('/api/rvw/ratings', handle((_req, actor) => reviews.listMyRatings(actor)));

  // this here lets any logged in user ask for a restaurant average
  // we need this so the menu and map can display restaurant ratings
  app.get('/api/rvw/restaurants/:restaurantId/average-rating', handle((req) =>
    reviews.restaurantRating(req.params.restaurantId)));

  // here it basically accepts a delivered order id plus both scores and creates the review
  // we need this so the rating form has a place to send its data
  app.post('/api/rvw/orders/:orderId/rating', handle((req, actor) =>
    reviews.submitRating(
      actor,
      Number(req.params.orderId),
      req.body?.restaurantRating,
      req.body?.courierRating,
    ), 201));
}
