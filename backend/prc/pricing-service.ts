
import { readFileSync } from 'node:fs';
import type { Actor, OrderService } from '../ord/order-service.ts';
import type { OrderLine } from '../ord/order.ts';
import type { DeliveredOrderEvent } from '../dlv/handoff-service.ts';
import { OrderError } from '../ord/order-states.ts';


type CatalogLookup = {
  getRestaurant(id: string): { staffEmails: string[] } | undefined;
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
  actorEmail: string;
};

export class PrcError extends Error {}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function loadPricingFees(url = new URL('./pricing.json', import.meta.url)): PricingFees {
  const fees = JSON.parse(readFileSync(url, 'utf8')) as PricingFees;
  for (const key of ['deliveryFee', 'serviceFee', 'smallOrderThreshold', 'smallOrderSurcharge'] as const) {
    if (typeof fees[key] !== 'number' || !Number.isFinite(fees[key]) || fees[key] < 0) {
      throw new PrcError(`pricing.json field '${key}' must be a number of 0 or more.`);
    }
  }
  return fees;
}

export function computeFare(items: OrderLine[], fees: PricingFees): FareBreakdown {
  const subtotal = roundMoney(items.reduce((sum, line) => sum + line.price * line.quantity, 0));
  const smallOrderSurcharge = subtotal < fees.smallOrderThreshold ? fees.smallOrderSurcharge : 0;
  const deliveryFee = fees.deliveryFee;
  const serviceFee = fees.serviceFee;
  const total = roundMoney(subtotal + deliveryFee + serviceFee + smallOrderSurcharge);
  return { subtotal, deliveryFee, serviceFee, smallOrderSurcharge, total };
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
    fees: PricingFees = loadPricingFees(),
  ) {
    this.fees = fees;
  }

  getFees(): PricingFees {
    return { ...this.fees };
  }


  recordDelivery(event: DeliveredOrderEvent): OrderSummary {
    if (this.summaries.has(event.orderId)) {
      throw new PrcError(`Order #${event.orderId} already has a pricing summary.`);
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
      throw new PrcError(`Order summary #${orderId} was not found.`);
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
    return this.ledger.map(entry => this.copyLedger(entry));
  }


  refund(actor: Actor, orderId: number) {
    if (actor.role !== 'operator') throw new PrcError('Only operators can refund a delivered order.');
    const summary = this.summaries.get(orderId);
    if (!summary) throw new PrcError(`Order summary #${orderId} was not found.`);
    if (summary.status === 'refunded') throw new PrcError(`Order #${orderId} was already refunded.`);

    let order;
    try {
      order = this.orders.refundDelivered(actor, orderId);
    } catch (error) {
      if (error instanceof OrderError) throw new PrcError(error.message);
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
    if (actor.role !== 'operator') throw new PrcError('Only operators can reset pricing and the ledger.');
    this.summaries.clear();
    this.ledger = [];
    this.nextLedgerId = 1;
  }

  private canSee(actor: Actor, summary: OrderSummary): boolean {
    switch (actor.role) {
      case 'operator':
        return true;
      case 'customer':
        return summary.customerEmail === actor.email.toLowerCase();
      case 'restaurant': {
        const restaurant = this.catalog.getRestaurant(summary.restaurantId);
        return restaurant?.staffEmails.includes(actor.email.toLowerCase()) ?? false;
      }
      case 'courier': {
        const courierId = this.courierIdByEmail.get(actor.email.toLowerCase());
        return courierId !== undefined && summary.courierId === courierId;
      }
      default:
        return false;
    }
  }

  private copySummary(summary: OrderSummary): OrderSummary {
    return {
      ...summary,
      items: summary.items.map(item => ({ ...item })),
      fare: { ...summary.fare },
    };
  }

  private copyLedger(entry: LedgerEntry): LedgerEntry {
    return {
      ...entry,
      ...(entry.fare ? { fare: { ...entry.fare } } : {}),
    };
  }
}
