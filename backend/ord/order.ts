// the Order class. in the State pattern this is the "context":
// it keeps its current state object and just passes every command to it

import { OrderStates, type OrderState, type OrderStatus } from './order-states.ts';

export type OrderLine = { itemId: string; name: string; price: number; quantity: number };

export class Order {
  private state: OrderState = OrderStates.placed; // every new order starts as placed
  rejectionReason?: string;
  readonly placedAt = new Date().toISOString();
  updatedAt = this.placedAt;

  constructor(
    readonly id: number,               // ids go up in the order customers placed them (the queue uses this)
    readonly restaurantId: string,
    readonly restaurantName: string,
    readonly customerEmail: string,
    readonly lines: OrderLine[],
  ) {}

  get status(): OrderStatus { return this.state.name; }

  get total(): number {
    const sum = this.lines.reduce((total, line) => total + line.price * line.quantity, 0);
    return Math.round(sum * 100) / 100;
  }

  // the current state decides if these are allowed or not
  accept(): void { this.state.accept(this); }
  reject(reason: string): void { this.state.reject(this, reason); }
  startPreparing(): void { this.state.startPreparing(this); }
  markReady(): void { this.state.markReady(this); }
  cancel(): void { this.state.cancel(this); }
  pickUp(): void { this.state.pickUp(this); }
  deliver(): void { this.state.deliver(this); }
  refund(): void { this.state.refund(this); }

  // only the state classes should call this
  changeState(next: OrderState): void {
    this.state = next;
    this.updatedAt = new Date().toISOString();
  }
}
