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
    if (actor.role !== 'customer') {
      throw new ReviewError('Only customers can rate a delivered order.');
    }

    const restaurantScore = this.checkRating(restaurantRating, 'restaurant');
    const courierScore = this.checkRating(courierRating, 'courier');
    const order = this.orders.getOrder(actor, orderId);
    if (order.status !== 'delivered') {
      throw new ReviewError('Only delivered orders can be rated.');
    }
    if (this.reviews.has(orderId)) {
      throw new ReviewError(`Order #${orderId} has already been rated.`);
    }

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
    this.reviews.set(orderId, review);
    return this.copyReview(review);
  }

  listMyRatings(actor: Actor): Review[] {
    if (actor.role !== 'customer') {
      throw new ReviewError('Only customers can view their submitted ratings.');
    }
    return [...this.reviews.values()]
      .filter(review => review.customerEmail === actor.email.toLowerCase())
      .map(review => this.copyReview(review));
  }

  restaurantRating(restaurantId: string): RestaurantRating {
    if (!this.catalog.getRestaurant(restaurantId)) {
      throw new ReviewError('Restaurant not found.');
    }
    const ratings = [...this.reviews.values()]
      .filter(review => review.restaurantId === restaurantId)
      .map(review => review.restaurantRating);
    const average = ratings.length
      ? Math.round((ratings.reduce((sum, score) => sum + score, 0) / ratings.length) * 100) / 100
      : null;
    return { restaurantId, averageRating: average, ratingCount: ratings.length };
  }

  reset(actor: Actor): void {
    if (actor.role !== 'operator') {
      throw new ReviewError('Only operators can reset ratings.');
    }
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
