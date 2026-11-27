import type { Actor, OrderService } from '../ord/order-service.ts';
import type { PricingService } from '../prc/pricing-service.ts';
import type { RestaurantCatalog } from '../ord/catalog.ts';

export type Review = {
  orderId: number;
  restaurantId: string;
  courierId: number;
  restaurantRating: number;
  courierRating: number;
  createdAt: string;
};

type StoredReview = Review & { customerEmail: string };

export type RestaurantRating = {
  restaurantId: string;
  averageRating: number | null;
  ratingCount: number;
};

export class ReviewError extends Error {}

export class ReviewService {
  // basically stores one review by order id so duplicate submissions are easy to reject
  // without this map ratings would disappear or the system would accept repeated submissions
  private reviews = new Map<number, StoredReview>();

  constructor(
    private catalog: Pick<RestaurantCatalog, 'getRestaurant'>,
    private orders: OrderService,
    private pricing: PricingService,
  ) {}

  submitRating(
    actor: Actor,
    orderId: number,
    restaurantRating: unknown,
    courierRating: unknown,
  ): Review {
    // here only customers are allowed to start a review
    if (actor.role !== 'customer') {
      throw new ReviewError('Only customers can rate a delivered order.');
    }

    // basically converts and validates both scores before touching the order
    // without this fractions strings or out of range values could get stored
    const restaurantScore = this.checkRating(restaurantRating, 'restaurant');
    const courierScore = this.checkRating(courierRating, 'courier');
    // this looks up the order and also makes sure the actor owns it
    // without this the customer could try to rate someone elses order
    const order = this.orders.getOrder(actor, orderId);
    // basically a review is only allowed after the order has actually been delivered
    if (order.status !== 'delivered') {
      throw new ReviewError('Only delivered orders can be rated.');
    }
    // this one checks the in memory review map so an order can only be rated once
    if (this.reviews.has(orderId)) {
      throw new ReviewError(`Order #${orderId} has already been rated.`);
    }

    // this gets the courier id that belongs to the delivery
    // without this there would be no courier info attached to the review
    const summary = this.pricing.getSummary(actor, orderId);
    const review: StoredReview = {
      orderId,
      restaurantId: order.restaurantId,
      courierId: summary.courierId,
      restaurantRating: restaurantScore,
      courierRating: courierScore,
      customerEmail: actor.email.toLowerCase(),
      createdAt: new Date().toISOString(),
    };
    // here it saves the review under the order id
    this.reviews.set(orderId, review);
    // basically hidess the internal customer email before the review goes outside the service
    return this.copyReview(review);
  }

  listMyRatings(actor: Actor): Review[] {
    // basically this endpoint is only useful for the customer who submitted ratings
    if (actor.role !== 'customer') {
      throw new ReviewError('Only customers can view their submitted ratings.');
    }
    // basically filters stored reviews down to this customer and removes private fields
    // without this each customer might see everyones review history
    return [...this.reviews.values()]
      .filter(review => review.customerEmail === actor.email.toLowerCase())
      .map(review => this.copyReview(review));
  }

  restaurantRating(restaurantId: string): RestaurantRating {
    // this make sure the requested restaurant really exists
    if (!this.catalog.getRestaurant(restaurantId)) {
      throw new ReviewError('Restaurant not found.');
    }
    // this grabs only restaurant scores for this restaurant
    // without this filter other restaurants would change the average, which obviously we dont want
    const ratings = [...this.reviews.values()]
      .filter(review => review.restaurantId === restaurantId)
      .map(review => review.restaurantRating);
    // basically computes the average and rounds it to two decimal places
    // without this block an empty restaurant would get a fake zero average
    const average = ratings.length
      ? Math.round((ratings.reduce((sum, score) => sum + score, 0) / ratings.length) * 100) / 100
      : null;
    return { restaurantId, averageRating: average, ratingCount: ratings.length };
  }

  reset(actor: Actor): void {
    // for this part only the operator is allowed to wipe demo ratings
    if (actor.role !== 'operator') {
      throw new ReviewError('Only operators can reset ratings.');
    }
    // basically empties all in memory review records
    this.reviews.clear();
  }

  private checkRating(value: unknown, subject: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
      throw new ReviewError(`The ${subject} rating must be a whole number from 1 to 5.`);
    }
    return value;
  }

  private copyReview(review: StoredReview): Review {
    const { customerEmail: _customerEmail, ...copy } = review;
    return copy;
  }
}
