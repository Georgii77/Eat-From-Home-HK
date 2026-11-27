
import { readFileSync } from 'node:fs';
import type { Actor, OrderService } from '../ord/order-service.ts';
import type { OrderLine } from '../ord/order.ts';
import type { DeliveredOrderEvent } from '../dlv/handoff-service.ts';
import { OrderError } from '../ord/order-states.ts';

type CatalogLookup = {
  getRestaurant(id: string):
    | {
        staffEmails: string[];
        menu: { id: string; name: string; price: number }[];
      }
    | undefined;
};

export type PricingFees = {
  deliveryFee: number;
  serviceFee: number;
  smallOrderThreshold: number;
  smallOrderSurcharge: number;
};

export type FareBreakdown = {
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  smallOrderSurcharge: number;
  total: number;
};

export type OrderSummary = {
  orderId: number;
  restaurantId: string;
  customerEmail: string;
  courierId: number;
  items: OrderLine[];
  deliveredAt: string;
  status: 'delivered' | 'refunded';
  fare: FareBreakdown;
  deliveryEventId: string;
  refundedAt?: string;
};

export type LedgerEntry = {
  id: number;
  orderId: number;
  type: 'charge' | 'refund';
  status: 'delivered' | 'refunded';
  amount: number;
  recordedAt: string;
  fare?: FareBreakdown;
  actorEmail?: string;
};

export class PrcError extends Error {}

// Calculate in cents to avoid floating-point rounding errors.
function toCents(amount: number, label: string): number {
  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount < 0
  ) {
    throw new PrcError(
      `${label} must be a finite number of 0 or more.`
    );
  }

  const cents = Math.round((amount + Number.EPSILON) * 100);

  if (!Number.isSafeInteger(cents)) {
    throw new PrcError(`${label} is too large to calculate safely.`);
  }

  return cents;
}

function validateFees(fees: PricingFees): void {
  if (!fees || typeof fees !== 'object') {
    throw new PrcError(
      'Pricing configuration must be an object.'
    );
  }

  for (const key of [
    'deliveryFee',
    'serviceFee',
    'smallOrderThreshold',
    'smallOrderSurcharge',
  ] as const) {
    toCents(fees[key], `Pricing fee '${key}'`);
  }
}

export function loadPricingFees(
  url = new URL('./pricing.json', import.meta.url)
): PricingFees {
  const fees: PricingFees = JSON.parse(
    readFileSync(url, 'utf8')
  );

  validateFees(fees);
  return fees;
}

// R-PRC-01: Calculate the fare using configurable fees.
export function computeFare(
  items: OrderLine[],
  fees: PricingFees
): FareBreakdown {
  validateFees(fees);

  if (!Array.isArray(items) || items.length === 0) {
    throw new PrcError(
      'A fare needs at least one order line.'
    );
  }

  const subtotalCents = items.reduce((sum, line) => {
    if (
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1
    ) {
      throw new PrcError(
        'Order line quantity must be a positive whole number.'
      );
    }

    const lineCents =
      toCents(line.price, 'Order line price') * line.quantity;

    if (
      !Number.isSafeInteger(lineCents) ||
      !Number.isSafeInteger(sum + lineCents)
    ) {
      throw new PrcError(
        'Order subtotal is too large to calculate safely.'
      );
    }

    return sum + lineCents;
  }, 0);

  const deliveryCents = toCents(
    fees.deliveryFee,
    'Delivery fee'
  );

  const serviceCents = toCents(
    fees.serviceFee,
    'Service fee'
  );

  const surchargeCents =
    subtotalCents <
    toCents(fees.smallOrderThreshold, 'Small-order threshold')
      ? toCents(fees.smallOrderSurcharge, 'Small-order surcharge')
      : 0;

  const totalCents =
    subtotalCents +
    deliveryCents +
    serviceCents +
    surchargeCents;

  if (!Number.isSafeInteger(totalCents)) {
    throw new PrcError(
      'Order total is too large to calculate safely.'
    );
  }

  return {
    subtotal: subtotalCents / 100,
    deliveryFee: deliveryCents / 100,
    serviceFee: serviceCents / 100,
    smallOrderSurcharge: surchargeCents / 100,
    total: totalCents / 100,
  };
}

export class PricingService {
  private summaries = new Map<number, OrderSummary>();
  private ledger: LedgerEntry[] = [];
  private nextLedgerId = 1;
  private fees: PricingFees;

  constructor(
    private catalog: CatalogLookup,
    private orders: OrderService,
    private courierIdByEmail: Map<string, number>,
    fees: PricingFees = loadPricingFees()
  ) {
    validateFees(fees);
    this.fees = { ...fees };
  }

  getFees(): PricingFees {
    return { ...this.fees };
  }

  quote(
    restaurantId: string,
    items: { itemId?: string; quantity?: number }[]
  ): { items: OrderLine[]; fare: FareBreakdown } {
    const restaurant = this.catalog.getRestaurant(restaurantId);

    if (!restaurant) {
      throw new PrcError('Restaurant not found.');
    }

    const lines = items.map(({ itemId, quantity = 1 }) => {
      const item = restaurant.menu.find(entry => entry.id === itemId);

      if (!item) {
        throw new PrcError(`Menu item '${itemId}' was not found.`);
      }

      return { itemId: item.id, name: item.name, price: item.price, quantity };
    });

    return { items: lines, fare: computeFare(lines, this.fees) };
  }

  // R-PRC-02: Create an order summary after delivery.
  recordDelivery(event: DeliveredOrderEvent): OrderSummary {
    if (this.summaries.has(event.orderId)) {
      throw new PrcError(
        `Order #${event.orderId} already has a pricing summary.`
      );
    }

    const fare = computeFare(event.items, this.fees);

    const summary: OrderSummary = {
      orderId: event.orderId,
      restaurantId: event.restaurantId,
      customerEmail: event.customerEmail.toLowerCase(),
      courierId: event.courierId,
      items: event.items.map(item => ({ ...item })),
      deliveredAt: event.deliveredAt,
      status: 'delivered',
      fare,
      deliveryEventId: event.eventId,
    };

    this.summaries.set(event.orderId, summary);

    // R-PRC-03: Store a charge in the ledger.
    this.ledger.push({
      id: this.nextLedgerId++,
      orderId: event.orderId,
      type: 'charge',
      status: 'delivered',
      amount: fare.total,
      recordedAt: event.deliveredAt,
      fare: { ...fare },
      actorEmail: event.customerEmail.toLowerCase(),
    });

    return this.copySummary(summary);
  }

  getSummary(actor: Actor, orderId: number): OrderSummary {
    const summary = this.summaries.get(orderId);

    if (!summary || !this.canSee(actor, summary)) {
      throw new PrcError(
        `Order summary #${orderId} was not found.`
      );
    }

    return this.copySummary(summary);
  }

  listHistory(actor: Actor): OrderSummary[] {
    return [...this.summaries.values()]
      .filter(summary => this.canSee(actor, summary))
      .sort((a, b) => a.orderId - b.orderId)
      .map(summary => this.copySummary(summary));
  }

  listLedger(actor: Actor): LedgerEntry[] {
    return this.ledger
      .filter(entry => {
        const summary = this.summaries.get(entry.orderId);

        return summary !== undefined && this.canSee(actor, summary);
      })
      .map(({ actorEmail, ...entry }) =>
        this.copyLedger(
          actor.role === 'operator' ? { ...entry, actorEmail } : entry
        )
      );
  }

  refund(actor: Actor, orderId: number) {
    if (actor.role !== 'operator') {
      throw new PrcError(
        'Only operators can refund a delivered order.'
      );
    }

    const summary = this.summaries.get(orderId);

    if (!summary) {
      throw new PrcError(
        `Order summary #${orderId} was not found.`
      );
    }

    if (summary.status === 'refunded') {
      throw new PrcError(
        `Order #${orderId} was already refunded.`
      );
    }

    let order;

    try {
      order = this.orders.refundDelivered(actor, orderId);
    } catch (error) {
      if (error instanceof OrderError) {
        throw new PrcError(error.message);
      }

      throw error;
    }

    const refundedAt = order.updatedAt;

    summary.status = 'refunded';
    summary.refundedAt = refundedAt;

    this.ledger.push({
      id: this.nextLedgerId++,
      orderId,
      type: 'refund',
      status: 'refunded',
      amount: summary.fare.total,
      recordedAt: refundedAt,
      fare: { ...summary.fare },
      actorEmail: actor.email.toLowerCase(),
    });

    return {
      summary: this.copySummary(summary),
      order,
    };
  }

  reset(actor: Actor): void {
    if (actor.role !== 'operator') {
      throw new PrcError(
        'Only operators can reset pricing and the ledger.'
      );
    }

    this.summaries.clear();
    this.ledger = [];
    this.nextLedgerId = 1;
  }

  private canSee(
    actor: Actor,
    summary: OrderSummary
  ): boolean {
    switch (actor.role) {
      case 'operator':
        return true;

      case 'customer':
        return (
          summary.customerEmail === actor.email.toLowerCase()
        );

      case 'restaurant': {
        const restaurant = this.catalog.getRestaurant(
          summary.restaurantId
        );

        return (
          restaurant?.staffEmails.includes(
            actor.email.toLowerCase()
          ) ?? false
        );
      }

      case 'courier': {
        const courierId = this.courierIdByEmail.get(
          actor.email.toLowerCase()
        );

        return (
          courierId !== undefined &&
          summary.courierId === courierId
        );
      }

      default:
        return false;
    }
  }

  private copySummary(
    summary: OrderSummary
  ): OrderSummary {
    return {
      ...summary,
      items: summary.items.map(item => ({ ...item })),
      fare: { ...summary.fare },
    };
  }

  private copyLedger(
    entry: LedgerEntry
  ): LedgerEntry {
    return {
      ...entry,
      ...(entry.fare
        ? { fare: { ...entry.fare } }
        : {}),
    };
  }
}
