// preparation queue for each restaurant (R-ORD-03)
// every restaurant has its own queue of accepted orders, kept in the order they arrived.
// an order can only start preparing if it's first in line, so nothing gets prepared out of turn.
// the queue never refuses an order, it only decides the order they get prepared in.

import type { Order } from './order.ts';

export class PreparationQueue {
  private queues = new Map<string, Order[]>(); // restaurantId -> accepted orders waiting

  // puts the order where it belongs by arrival (so an older order accepted later still goes first)
  enqueue(order: Order): void {
    const queue = this.queues.get(order.restaurantId) ?? [];
    const index = queue.findIndex(waiting => waiting.id > order.id);
    if (index === -1) queue.push(order);
    else queue.splice(index, 0, order);
    this.queues.set(order.restaurantId, queue);
  }

  // the order that has to be prepared next at this restaurant
  next(restaurantId: string): Order | undefined {
    return this.queues.get(restaurantId)?.[0];
  }

  remove(order: Order): void {
    const queue = this.queues.get(order.restaurantId);
    if (queue) this.queues.set(order.restaurantId, queue.filter(waiting => waiting.id !== order.id));
  }

  // 1 = next up, null = not in the queue
  positionOf(order: Order): number | null {
    const index = this.list(order.restaurantId).findIndex(waiting => waiting.id === order.id);
    return index === -1 ? null : index + 1;
  }

  list(restaurantId: string): Order[] {
    return [...(this.queues.get(restaurantId) ?? [])];
  }

  clear(): void { this.queues.clear(); }
}
