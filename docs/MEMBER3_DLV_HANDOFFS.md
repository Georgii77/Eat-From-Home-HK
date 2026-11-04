# Member 3 - DLV Handoffs, Safety & ORD Integration

## Role

Member 3 is responsible for the courier handoffs in DLV: the courier confirming pickup at the restaurant and delivery to the customer, the courier safety rules (one order at a time, no going offline while carrying), the operator reassignment of a stalled order, and connecting all of it to the ORD state guards and event ids.

## What was added

- `ord/order-states.ts` + `ord/order.ts` - extended the Phase II State pattern with `picked_up` and `delivered`. Pickup is only allowed from `ready` and delivery only from `picked_up` (R-ORD-04)
- `ord/order-service.ts` - `confirmPickup`, `confirmDelivery` and `recordReassignment`, every one saved with an event id (R-ORD-05)
- `dlv/handoff-service.ts` - checks the courier is the one assigned, does the ORD transition, then updates the courier (assigned -> carrying -> idle). After a delivery it sends a delivered event that PRC can listen to with `handoffs.onDelivered(...)`
- `dlv/dispatch-service.ts` - added the operator `reassign` (R-DLV-02): only before pickup, the stalled courier goes offline and the order goes back to the front of the dispatch queue
- `dlv/handoff-routes.ts` - the new endpoints
- `dlv/handoff.test.ts` - 10 tests for the handoffs, forbidden transitions and permissions

In `server.ts` only 4 lines were added, to create the handoff service and register its routes.

## Endpoints

```text
POST /api/dlv/orders/:orderId/pickup     courier
POST /api/dlv/orders/:orderId/deliver    courier
POST /api/dlv/orders/:orderId/reassign   operator
```

## Testing

```text
cd backend
npm install
npx tsx --test ord/order.test.ts dlv/dispatch.test.ts dlv/handoff.test.ts
npm run dev
```
