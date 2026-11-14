# Behavioural Model - Member 5

LeChef | SOEN 343 Phase III | Prepared 13 November 2026

This is the complete Member 5 section and supporting model package, not the combined seven-person submission. It contains the nine Appendix B use cases, two activity diagrams, the continuation sequence diagram, implementation traceability and verification evidence. No repository files were changed remotely. Personal names, IDs and contributions must be provided by the team rather than inferred.

## 1. Basis and model conventions

The Phase III instructions, sections 5.2.1 and 5.2.2, determine the nine use cases and three diagrams. The task-division PDF assigns their standardization and traceability to Member 5. The earlier local Montreal Eats_phase1.pdf supplies the detailed DLV/PRC requirement wording. Phase III adds R-PRC-05. Its body explicitly requests activity diagrams; this package follows that instruction despite the submission-template reference to state machines.

The implementation baseline is the supplied Eat-From-Home-HK-main.zip. The archive SHA-256 is recorded in verification/source.json. The GitHub main page was inspected read-only and displayed commit bffa9887c17d21f3a43e78237f4c82c93686bb67 and zero tags. The ZIP has no Git metadata, so its identity with that commit is not asserted. No phase3-tagged baseline was available for verification. All code locations below refer to the ZIP, not an unverified release tag.

Use-case IDs map one-to-one to R-DLV-01..04 and R-PRC-01..05. Some requirements are invariants rather than standalone user goals; their use cases include the commands that exercise them. Every external command requires an authenticated session (R-REG-02). Internal callbacks are not unauthenticated public commands. Numbered success steps describe the normal flow; extensions record guarded alternatives and actual limitations.

The figures are tool-rendered UML activity and sequence diagrams with editable PlantUML sources. B1 is the full Order activity, B2 the Courier activity, and B3 the ready-to-summary sequence. Rectangular activities name work performed; status values annotate the resulting domain state. Decisions carry guards and requirement IDs. These are behavioural views of the reviewed implementation, with discrepancies G1-G4 stated explicitly.

Key invariants: dispatch only ready orders; one outstanding offer and at most one active assignment per courier; only the assigned courier may confirm each handoff; no duty-off while carrying; accepted assignments change only by explicit operator reassignment before pickup. An offer is not acceptance: the courier remains idle but is excluded from further offers. Delivery makes the courier idle and retries waiting orders before invoking PRC handlers. The summary becomes available through a later authenticated read.

## 2. Appendix B use cases


### UC-DLV-01 - Dispatch a ready order

**ID:** UC-DLV-01

**Title:** Dispatch a ready order

**Description:** Make an order eligible for courier dispatch only after the restaurant has successfully marked it ready.

**Primary Actor:** Restaurant staff (initiating actor); DLV is the receiving subsystem.

**Preconditions:** The initiating staff member is authenticated and belongs to the order restaurant. The order is preparing. Restaurant and courier coordinates are valid.

**Postconditions:** The order remains ready. DLV records one pending ready-order record and either creates one courier offer or retains the order in the dispatch queue. No accepted assignment exists until UC-DLV-02 succeeds.

**Inputs:** Authenticated staff session, order ID, target status ready; server-produced order ID, restaurant ID and ready status.

**Outputs:** Updated ready order with lastEventId; courier offer or queued order.

**Main Success Scenario:**

1. Staff submits the ready command for their restaurant order.
2. OrderService checks role and ownership; PreparingState permits ready and ORD records an event ID.
3. The order route invokes the ready callback wired in server.ts.
4. DispatchService.orderReady verifies ready status and valid IDs/coordinates; repeated readiness is ignored.
5. DLV inserts the order into readyOrders and DispatchQueue, then attempts dispatch.
6. If an eligible courier exists, DLV offers the order using UC-DLV-02; otherwise UC-DLV-04 retains it.

**Extensions and guards:**

- A non-ready event is rejected before queue/offer mutation (R-DLV-01).
- An unauthorized staff member or skipped ORD transition is refused (R-REG-02, R-ORD-04).
- No eligible courier is a valid queued outcome, not an order rejection (R-DLV-04).

**Traceability:** R-DLV-01; Figures B1, B3; backend/ord/order-routes.ts:61; backend/dlv/dispatch-service.ts:277; backend/server.ts (ready callback); checks dispatch.test.ts:73; order.test.ts:44; P5-05.


### UC-DLV-02 - Offer, accept or reassign a delivery

**ID:** UC-DLV-02

**Title:** Offer, accept or reassign a delivery

**Description:** Offer a ready order to the nearest eligible courier, let only that courier accept it, and preserve an accepted binding unless an operator explicitly reassigns it before pickup.

**Primary Actor:** Courier; Platform Operator for the reassignment extension.

**Preconditions:** A ready order is pending. Eligible couriers are idle, on duty and have no outstanding offer. Acceptance requires an existing offer to the authenticated configured courier.

**Postconditions:** On acceptance the courier is assigned, activeOrderId identifies exactly this order, the offer is removed and the order leaves the waiting queue. The order remains ready. Operator reassignment releases the old binding and reoffers or queues the order.

**Inputs:** Ready-order restaurant position, seeded courier IDs/positions; courier session and offered order ID; operator session and order ID for reassignment.

**Outputs:** Courier view or reassignment result with previousCourierId, offeredTo, eventId and reason.

**Main Success Scenario:**

1. DLV selects eligible couriers and ranks them by distance, breaking equal distances by lowest courier ID.
2. DLV reserves one offer for the selected courier. An offer alone leaves courier.state idle.
3. The courier views and accepts their own offer.
4. DLV checks offer ownership and courier availability, sets activeOrderId and state assigned, and removes the offer and queue entry.
5. DLV retries other queued orders without changing this accepted assignment.

**Extensions and guards:**

- Decline or duty-off with a pending offer clears that offer, sets the courier offline and immediately retries the waiting order with another eligible courier.
- Operator reassignment before pickup releases the old courier to offline, moves the order to the queue front and retries. HandoffService records the command as an ORD event. There is no automatic stall timeout.
- An unrelated courier, a second accepted order, non-operator reassignment or reassignment while carrying is refused.
- Distance mismatch G1: the specification requires straight-line grid distance; the reviewed source uses Haversine distance. Figures disclose the implemented rule rather than claiming equivalence.

**Traceability:** R-DLV-02; Figures B1, B2, B3; backend/dlv/dispatch-service.ts:328,343,406,450; backend/dlv/handoff-service.ts:79; checks dispatch.test.ts:46,86,117,133; handoff.test.ts:163,188.


### UC-DLV-03 - Manage duty and confirm safe handoffs

**ID:** UC-DLV-03

**Title:** Manage duty and confirm safe handoffs

**Description:** Manage availability and complete pickup/delivery while enforcing one active order, assignment ownership and the required order/courier state pairs.

**Primary Actor:** Courier.

**Preconditions:** The courier is authenticated and configured. Duty-on starts from offline. Pickup requires an accepted assignment to this courier with order ready. Delivery requires that same order picked_up and courier carrying.

**Postconditions:** Duty-on yields idle and triggers retry. Pickup yields order picked_up and courier carrying. Delivery yields order delivered and courier idle with no active order; ORD records transition IDs and a delivered event is passed to PRC. Successful duty-off yields offline.

**Inputs:** Courier session; boolean onDuty for a duty toggle; order ID for pickup or delivery.

**Outputs:** Courier view; pickup/delivery result containing order and courier; delivered-event facts for PRC.

**Main Success Scenario:**

1. The courier goes on duty; CourierRegistry moves offline to idle and notifies availability observers.
2. After accepting an offer through UC-DLV-02, the courier confirms pickup.
3. HandoffService verifies activeOrderId and assigned state, asks ORD to perform ready to picked_up, then sets the courier carrying.
4. The courier confirms delivery; HandoffService checks ownership and carrying state.
5. ORD performs picked_up to delivered and records an event ID. DLV clears the assignment, sets the courier idle and immediately retries the queue.
6. HandoffService invokes delivered handlers with order lines, customer, courier, timestamp and delivery event ID; PRC performs UC-PRC-01 through UC-PRC-03.

**Extensions and guards:**

- Duty-off while carrying is refused. The implementation additionally refuses duty-off while assigned.
- Pickup before acceptance, delivery before pickup, duplicate handoffs, a wrong courier and a second assignment are refused.
- An idle courier without an offer can go offline; duty-off with a pending offer follows the decline branch of UC-DLV-02.
- No physical travel, location verification or payment-provider transaction is simulated.

**Traceability:** R-DLV-03; Figures B1, B2, B3; backend/dlv/handoff-service.ts:41,54; backend/dlv/dispatch-service.ts:303; backend/ord/order-service.ts:133,138; checks handoff.test.ts:47,79,88,100,125,142; P5-02.


### UC-DLV-04 - Queue and retry an unassigned ready order

**ID:** UC-DLV-04

**Title:** Queue and retry an unassigned ready order

**Description:** Keep a ready order waiting when no eligible courier exists and retry automatically when a courier becomes idle.

**Primary Actor:** DLV availability notification (trigger); Platform Operator observes the queue.

**Preconditions:** A ready order is known to DLV and no eligible courier is available, or an availability notification occurs with waiting orders.

**Postconditions:** The order stays ready until accepted/picked up. It is either still queued or has one pending offer; acceptance removes it from the internal queue. Retry never changes the fixed courier selection rule.

**Inputs:** Ready-order facts; courier-idle notification caused by duty-on or completed delivery; operator session for queue inspection.

**Outputs:** Operator-visible waiting queue; eventual courier offer; unchanged ready order if nobody qualifies.

**Main Success Scenario:**

1. DLV enqueues the ready order once before attempting dispatch.
2. If no eligible courier exists, dispatch stops and retains waiting orders.
3. An authenticated operator can inspect orders awaiting offers.
4. A courier going on duty or completing delivery causes CourierRegistry to notify DispatchService.onCourierIdle.
5. DLV retries queued orders in insertion order, skipping orders already offered, and applies UC-DLV-02.
6. Once the courier accepts, the order is removed from the queue.

**Extensions and guards:**

- If no courier qualifies during retry, the order continues waiting without a fabricated assignment.
- Declining an offer clears it and retries immediately; the order remains available.
- The operator queue view hides orders that already have outstanding offers, although those remain internally queued until acceptance.
- Explicit operator reassignment has a queue-front exception; this is distinct from normal insertion-order retry.

**Traceability:** R-DLV-04; Figures B1, B2, B3; backend/dlv/dispatch-service.ts:75 (DispatchQueue),273,362,431; CourierRegistry.goOnDuty and completeDelivery; checks dispatch.test.ts:99,145; handoff.test.ts:188; P5-05.


### UC-PRC-01 - Compute a deterministic delivered-order charge

**ID:** UC-PRC-01

**Title:** Compute a deterministic delivered-order charge

**Description:** Compute the fare from captured order lines and four configured pricing values using the same deterministic rule for the same inputs.

**Primary Actor:** DLV delivered-event publisher (supporting actor); Customer is the beneficiary.

**Preconditions:** PricingService has loaded four finite nonnegative values from pricing.json. A successful delivery publishes captured menu-price order lines. No summary exists for this order yet.

**Postconditions:** A fare breakdown contains subtotal, delivery fee, service fee, applicable small-order surcharge and total rounded to two decimals. UC-PRC-02 and UC-PRC-03 retain it.

**Inputs:** DeliveredOrderEvent.items (price and quantity); deliveryFee, serviceFee, smallOrderThreshold and smallOrderSurcharge.

**Outputs:** FareBreakdown; current fee values are also readable through GET /api/prc/fees after authentication.

**Main Success Scenario:**

1. At service construction loadPricingFees reads pricing.json and validates all four values.
2. Delivery calls PricingService.recordDelivery with captured order facts.
3. computeFare rounds the sum of price times quantity to two decimals.
4. If rounded subtotal is strictly less than the threshold, apply the configured surcharge; at equality apply zero.
5. Add subtotal, delivery fee, service fee and surcharge, round the total to two decimals, and retain the breakdown.

**Extensions and guards:**

- An invalid configured fee throws PrcError rather than silently substituting a value.
- A second recordDelivery for the same order throws and adds no duplicate charge.
- The code uses numeric arithmetic and Math.round(value * 100) / 100. Same-input determinism is supported; this is not a general decimal-money library.

**Traceability:** R-PRC-01; Figures B1, B3; backend/prc/pricing-service.ts:58 (loadPricingFees),68 (computeFare),97 (recordDelivery); backend/prc/pricing.json; checks P5-01, P5-02, P5-03.


### UC-PRC-02 - View an order summary after delivery

**ID:** UC-PRC-02

**Title:** View an order summary after delivery

**Description:** Provide a delivered-order summary showing ordered items and computed fare, with later refund status if applicable.

**Primary Actor:** Customer (other authorized roles may retrieve summaries within their scope).

**Preconditions:** The user is authenticated. A successful delivery has created a pricing summary. The requesting user is authorized for that order under UC-PRC-04.

**Postconditions:** The authorized user receives a copy of the summary. Reading it does not mutate the order, fare or ledger.

**Inputs:** Authenticated user and order ID for GET /api/prc/orders/:orderId/summary, or the history request used by the current dashboard.

**Outputs:** Order ID, restaurant ID, customer email, courier ID, items, deliveredAt, status, fare, deliveryEventId and optional refundedAt.

**Main Success Scenario:**

1. DLV invokes the delivered handler and recordDelivery constructs a summary from delivered facts and UC-PRC-01 fare.
2. The customer opens Pricing & History and requests a refresh (the implemented dashboard reads /api/prc/history).
3. PricingService filters history using canSee and returns defensive copies.
4. The dashboard maps the fare to subtotal, delivery, service and optional small-order rows and displays the total.

**Extensions and guards:**

- For the dedicated summary API, an absent summary or unauthorized order produces the same not-found error.
- Before delivery, there is no PRC summary. Dashboard order.total is only an item subtotal fallback, not evidence of a final billed fare.
- There is no push notification of the summary in the reviewed code; a subsequent authenticated read provides it.

**Traceability:** R-PRC-02; Figures B1, B3; backend/prc/pricing-service.ts:97,127; backend/prc/pricing-routes.ts; frontend/src/App.tsx:295,858; checks P5-02, P5-03.


### UC-PRC-03 - Record a charge and inspect billing ledger

**ID:** UC-PRC-03

**Title:** Record a charge and inspect billing ledger

**Description:** Retain billing entries with order ID, entry type, state at recording, timestamp and charge. The full requirement covers all orders; the reviewed implementation records delivered charges and later refunds only (G3).

**Primary Actor:** DLV delivered-event publisher for recording; Platform Operator for inspection.

**Preconditions:** A successful delivery provides order facts and a computed fare. Inspection requires authentication; operator-only ledger access is the intended role boundary but is missing in the reviewed endpoint (G2).

**Postconditions:** After delivery exactly one charge entry exists for the order with status delivered. A later refund appends a separate entry with status refunded and leaves the original charge unchanged. Rejected/cancelled orders are currently absent.

**Inputs:** Delivered event and fare; authenticated operator ledger request; optional operator refund through UC-PRC-05.

**Outputs:** Ledger entries: id, orderId, type, status, amount, recordedAt, fare, actorEmail.

**Main Success Scenario:**

1. recordDelivery rejects duplicate summaries, then computes fare and stores the summary.
2. The service appends a charge entry with the delivered timestamp, fare total and customer identity.
3. An operator requests GET /api/prc/ledger.
4. The current route returns copied entries in append order. The intended operator access guard is an outstanding implementation gap.

**Extensions and guards:**

- Refund is a separate positive amount with type refund; compute a net by subtracting refund amounts from charge amounts. Do not add both as revenue.
- Reset clears the in-memory ledger and restarts IDs. Persistence across restart is not implemented.
- G2: listLedger ignores actor.role and the route has no extra role check, so any authenticated user can currently obtain the entire ledger.
- G3: only delivered and refunded records/timestamps are stored in PRC, rather than all order outcomes and lifecycle timestamps. ORD EventLog separately stores transitions.

**Traceability:** R-PRC-03; Figures B1, B3; backend/prc/pricing-service.ts:97,143,148,183; backend/prc/pricing-routes.ts:35; backend/ord/event-log.ts; checks P5-02, P5-04; finding checks P5-06 and P5-07.


### UC-PRC-04 - Read history within the authenticated role

**ID:** UC-PRC-04

**Title:** Read history within the authenticated role

**Description:** Return only authorized priced order summaries for the current actor. Apply the same visibility rule to individual summary lookup.

**Primary Actor:** Customer, Restaurant staff, Courier or Platform Operator.

**Preconditions:** A user is authenticated. PRC may contain zero or more delivered/refunded summaries. Restaurant staff membership and courier email-to-ID mappings are configured.

**Postconditions:** The response contains only summaries permitted by that actor: own customer orders, own restaurant orders, deliveries carried by that courier, or every summary for an operator. No state changes.

**Inputs:** Authenticated email and role, current catalog staff memberships and courier mapping; GET /api/prc/history.

**Outputs:** Authorized OrderSummary array sorted by ascending order ID, or an empty array.

**Main Success Scenario:**

1. The server resolves the authenticated user from the bearer session.
2. PricingService.listHistory evaluates canSee for each summary.
3. A customer matches customerEmail; restaurant staff match the restaurant staffEmails; a courier matches the summary courierId via their email mapping; an operator matches all.
4. The service sorts visible summaries by orderId and returns copies of items and fare.
5. The requesting client displays only those results.

**Extensions and guards:**

- An unrelated customer, restaurant or courier receives no matching summary. An unknown role sees none.
- The backend supports all four roles, but the reviewed dashboard renders Pricing & History only for customer and operator (G4).
- History is currently priced delivered/refunded summaries, not every active/rejected/cancelled order (G3). The unguarded raw ledger route G2 bypasses this scoped interface.

**Traceability:** R-PRC-04; Figures B3 (customer read); B1/B2 supply ownership facts; backend/prc/pricing-service.ts:127,135,190; backend/prc/pricing-routes.ts; frontend/src/App.tsx:1398; checks P5-03; P5-06 demonstrates separate ledger bypass.


### UC-PRC-05 - Refund a delivered order as operator

**ID:** UC-PRC-05

**Title:** Refund a delivered order as operator

**Description:** Refund one delivered order through an explicit operator command while preserving the original billing record.

**Primary Actor:** Platform Operator.

**Preconditions:** The operator is authenticated. A pricing summary exists, its status is not refunded, and ORD status is delivered.

**Postconditions:** ORD and summary status are refunded; refundedAt is set from the ORD update; a new refund ledger entry is appended. The original delivered charge remains unchanged. A second refund is refused.

**Inputs:** Operator session and order ID; POST /api/prc/orders/:orderId/refund.

**Outputs:** Updated summary and order with ORD event ID available on the order; separate refund entry in the ledger.

**Main Success Scenario:**

1. The operator selects Refund for a delivered order.
2. PricingService.refund checks operator role, existing summary and absence of a previous refund.
3. OrderService.refundDelivered verifies delivered status, invokes DeliveredState.refund and records the transition event.
4. PRC updates summary.status and refundedAt.
5. PRC appends a distinct refund entry with its own ID, positive original fare total, refunded status, timestamp and operator identity.
6. The endpoint returns the updated order and summary; the operator dashboard refreshes ledger data.

**Extensions and guards:**

- A non-operator is refused without changing order, summary or ledger.
- Missing summary, a non-delivered ORD state or a previously refunded summary is refused.
- Refund is a simulator billing record; no external payment reversal is implemented.
- The original charge entry remains delivered as a historical snapshot; the current final status is in the summary and refund entry.

**Traceability:** R-PRC-05; Figures B1; backend/prc/pricing-service.ts:148; backend/ord/order-service.ts:142; backend/ord/order-states.ts:93; frontend/src/App.tsx:886; checks P5-04.


## 3. Diagram commentary

**Figure B1 - Full Order activity.** Placement requires an authenticated customer, an open restaurant and available order lines (R-ORD-02). Staff may accept or reject a placed order. The customer can cancel only while placed; the operator may also cancel from accepted or preparing in this implementation. Only the FIFO head starts preparing (R-ORD-03). Ready cannot be cancelled or rejected in this implementation. Pickup and delivery are explicit courier commands and cannot be skipped (R-ORD-04, R-DLV-03). Delivered remains eligible for the optional operator refund (R-PRC-05); it is not an irrevocable terminal state. Rejected, cancelled and refunded are terminal. Each successful ORD transition records an event ID (R-ORD-05).

**Figure B2 - Courier activity.** Courier records begin offline. Going on duty produces idle and a retry notification. DLV may reserve a pending offer while the courier remains idle. Accepting produces assigned; declining takes the courier offline. Pickup yields carrying; delivery yields idle. Reassignment is an explicit operator action before pickup and releases the old courier offline. The diagram distinguishes a current offer from activeOrderId and shows refusals that preserve state. No fifth offered state is invented.

**Figure B3 - Continuation sequence.** It begins at the ready command, then shows the route callback into DLV, the eligible-courier versus no-idle-courier alternative, offer acceptance, guarded pickup, guarded delivery, immediate availability retry, delivered callback, fare calculation, charge/summary storage, and the customer's subsequent history read. PRC storage is internal to PricingService; there is no separate ledger service in the source. The selection note exposes the Haversine/grid discrepancy G1. The alternative rejoins only after an actual courier-idle event and successful offer.

## 4. Pricing evidence

All four values are loaded from backend/prc/pricing.json: deliveryFee = 4.99, serviceFee = 1.50, smallOrderThreshold = 20.00 and smallOrderSurcharge = 2.00. The service fee is a flat amount. Let S = round2(sum(price x quantity)). Total = round2(S + 4.99 + 1.50 + (2.00 if S < 20.00 else 0)). The threshold comparison is strict; an order at exactly 20.00 has no surcharge.

Hand-worked fixture: one item at 12.00 gives S = 12.00; 12.00 < 20.00, so charge = 12.00 + 4.99 + 1.50 + 2.00 = 20.49. At S = 19.99 the charge is 28.48; at S = 20.00 it is 26.49 because the surcharge disappears. These are verified fixture values, not invented menu entries claimed to exist in the seeded demonstration. The seven local checks read the actual configuration. For a live demo, choose actual menu lines and repeat this calculation using their captured prices.

A refund appends amount = 20.49 with type refund; the earlier charge of 20.49 remains. For net billing, subtract typed refunds from typed charges. The code does not use a negative refund amount. Billing and delivery records are in memory and cleared by reset/restart.

## 5. Verification and implementation gaps

The existing ORD/DLV/handoff/DASH suite was executed on the extracted copy: 45 tests, 42 passed and 3 failed. Two failing DASH tests expect courier markers for the courier/customer while map-service.ts currently returns markers only for operator/restaurant. The third failure expects the phrase "no skipped steps"; the service does reject the illegal accepted-to-ready transition, but its current error text does not match that regex. No production source or existing test was edited to make these failures pass.

The added local Member 5 checks produced 7/7 passes: configured fare/threshold boundary; complete handoffs and billing callback; role-scoped summary/history and duplicate delivery refusal; operator refund and append-only charge preservation; no-courier automatic retry; ledger-access defect reproduction; and cancelled-order omission reproduction. The last two are characterization checks for defects, not evidence of compliance. This is service-level evidence; no complete browser demo, deployed build or tagged-release test is claimed.

G1 - Dispatch distance (R-DLV-02). The project description requires straight-line distance on the seeded coordinate grid. dispatch-service.ts distanceKm computes Haversine distance and nearestEligibleCourier sorts by it, then ID. Its existing test explicitly expects real distance rather than raw degree differences. The module owner must reconcile this with the required fixed rule before claiming compliance. The models label the actual implementation and the required rule.

G2 - Ledger authorization (R-PRC-04; role permissions). GET /api/prc/ledger is behind authentication, but PricingService.listLedger ignores its actor argument and the route adds no role guard. An unrelated authenticated customer can obtain the whole ledger. The UI hiding ledger controls is not a backend permission check. P5-06 reproduces this. The intended operator-only view in UC-PRC-03 is therefore a documented gap, not an implemented guarantee.

G3 - All-order history/ledger coverage (R-PRC-03/04). PRC is populated only by recordDelivery and refund. Cancelled/rejected orders have no PRC record; priced history includes only delivered/refunded summaries. Charge entries preserve status delivered even after a refund, while the separate refund entry and summary show refunded. Lifecycle timestamps remain in ORD EventLog instead of a complete PRC ledger row. P5-07 reproduces the cancelled omission. Do not describe this as an all-outcome billing ledger without an owner-approved change.

G4 - History UI by role (R-PRC-04; R-DASH-01). Backend canSee supports customer, restaurant, courier and operator, but App.tsx renders Pricing & History only for customer/operator. Restaurant/courier history can be inspected at service/API level but is not exposed through that tab. This is separate from the passing backend role-filter check.

Other boundaries: assigned couriers cannot voluntarily go offline in this implementation, which is stricter than the carrying-only minimum. Reassignment is allowed by operator command for any accepted not-yet-picked-up assignment; no automatic offline/stall detector exists. Handoff updates and delivered callbacks are synchronous, not an atomic persistent transaction. The report does not claim rollback across a failing pricing callback. These details should be explained consistently with the team's chosen design.

## 6. Integration and honest attribution

Member 7 can insert this behavioural section, its traceability table and Figures B1-B3 into the combined report. Member 5 should obtain module-owner review of the guards and explicitly resolve or retain G1-G4; this package was generated from code review, not from claimed conversations with the owners. No names, student IDs, authorship percentages, commit history or review approvals have been fabricated. Updating GitHub, creating a phase3 tag and submitting to Moodle remain team actions; this task made no remote changes.

Suggested truthful AI disclosure: "OpenAI Codex generated the initial Member 5 behavioural-model package, including nine use-case drafts, PlantUML diagram sources, traceability and local service checks, using our supplied requirements and project ZIP. It also identified implementation discrepancies. The team must record the review, reasoning and substantive revisions it actually performs before submission." The Phase III document states Level 1 Limited AI Use and requires the substantive work to remain the students' own; this generated package needs that review and revision, and must not be described as unaided student work.

## 7. Sources

1. SOEN 343 Project Phase III.pdf, sections 5.2, 5.4, 6.3, 8 and Appendix B (local supplied assignment).
2. Phase3_Task_Division_7_Members.pdf, Person 5 and shared ownership rules (local supplied task plan).
3. Montreal Eats_phase1.pdf, pages 5-6 and 8, detailed ORD/DLV/PRC requirements (local existing project description).
4. Eat-From-Home-HK-main.zip, local project baseline; exact SHA-256 in verification/source.json.
5. https://github.com/Georgii77/Eat-From-Home-HK (read-only main-page/source inspection on 13 November 2026; not claimed to be the phase3 tag).
