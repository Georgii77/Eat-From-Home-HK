# Member 4 - ORD Order Lifecycle & Queue

## Role

Member 4 is responsible for the order part of ORD: placing orders, accept/reject, preparing, ready, the preparation queue for each restaurant, permission checks, event ids for every state change, and design pattern #3 (State).

## What was added

All the code is in `backend/ord/`:

- `order-states.ts` + `order.ts` - order lifecycle using the State pattern (placed -> accepted -> preparing -> ready, rejected and cancelled are final). Skipping a step gives an error (R-ORD-04)
- `preparation-queue.ts` - queue of accepted orders for each restaurant, in arrival order. Only the first order can start preparing (R-ORD-03)
- `event-log.ts` - every state change is saved with an event id like EVT-0001 (R-ORD-05)
- `order-service.ts` - permission checks for every command + the logic for each command
- `order-routes.ts` - the order endpoints
- `catalog.json` - seed restaurants and menus (LeChef Downtown is open, Truffle Risotto is sold out, Le Petit Bistro is paused)

In `server.ts` only 2 lines were added, to register the order routes after the login middleware.

## Endpoints

```text
GET  /api/orders
POST /api/orders
PUT  /api/orders/:id/status
GET  /api/orders/:id
GET  /api/orders/:id/events
GET  /api/queue
GET  /api/events
POST /api/orders/reset
```

These match the ORD endpoints the dashboard expects (see MEMBER6_INTEGRATION.md).

## Testing

```text
cd backend
npm install
npx tsx --test ord/order.test.ts
npm run dev
```
