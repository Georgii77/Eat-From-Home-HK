import type { RestaurantCatalog } from './catalog.ts';
import type { Order } from './order.ts';
import type { Actor } from './order-service.ts';

export class OrderVisibility {
  constructor(private catalog: RestaurantCatalog) {}

  canSee(actor: Actor, order: Order): boolean {
    switch (actor.role) {
      case 'operator': return true;
      case 'customer': return order.customerEmail === actor.email;
      case 'restaurant':
        return this.catalog.getRestaurant(order.restaurantId)?.staffEmails.includes(actor.email.toLowerCase()) ?? false;
      case 'courier': return order.status === 'ready' || order.status === 'picked_up';
    }
  }

  canRate(actor: Actor, order: Order): boolean {
    return actor.role === 'customer' && order.customerEmail === actor.email && order.status === 'delivered';
  }
}
