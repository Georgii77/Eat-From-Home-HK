import type { RestaurantCatalog } from './catalog.ts';
import type { Order } from './order.ts';
import type { Actor } from './order-service.ts';

export class OrderVisibility {
  constructor(private catalog: RestaurantCatalog) {}

  canSee(actor: Actor, order: Order): boolean {
    switch (actor.role) {
      case 'operator': return true;
      case 'customer': return order.customerEmail === actor.email;
      case 'restaurant': return this.isStaffOf(actor, order.restaurantId);
      case 'courier': return order.status === 'ready' || order.status === 'picked_up';
    }
  }

  isStaffOf(actor: Actor, restaurantId: string): boolean {
    return this.catalog.getRestaurant(restaurantId)?.staffEmails.includes(actor.email.toLowerCase()) ?? false;
  }
}
