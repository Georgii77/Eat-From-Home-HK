# Requirement, model and implementation traceability

Locations refer to the supplied ZIP. Figure numbers B1-B3 match the PDF appendix. P5 checks are in verification/check-behaviour.ts. Existing tests are in backend/.

| Requirement | Use case | Figures | Source locations / symbols | Evidence |
|---|---|---|---|---|
| R-DLV-01 | UC-DLV-01 | B1, B3 | backend/ord/order-routes.ts:61; backend/dlv/dispatch-service.ts:277; backend/server.ts (ready callback) | dispatch.test.ts:73; order.test.ts:44; P5-05 |
| R-DLV-02 | UC-DLV-02 | B1, B2, B3 | backend/dlv/dispatch-service.ts:328,343,406,450; backend/dlv/handoff-service.ts:79 | dispatch.test.ts:46,86,117,133; handoff.test.ts:163,188 |
| R-DLV-03 | UC-DLV-03 | B1, B2, B3 | backend/dlv/handoff-service.ts:41,54; backend/dlv/dispatch-service.ts:303; backend/ord/order-service.ts:133,138 | handoff.test.ts:47,79,88,100,125,142; P5-02 |
| R-DLV-04 | UC-DLV-04 | B1, B2, B3 | backend/dlv/dispatch-service.ts:75 (DispatchQueue),273,362,431; CourierRegistry.goOnDuty and completeDelivery | dispatch.test.ts:99,145; handoff.test.ts:188; P5-05 |
| R-PRC-01 | UC-PRC-01 | B1, B3 | backend/prc/pricing-service.ts:58 (loadPricingFees),68 (computeFare),97 (recordDelivery); backend/prc/pricing.json | P5-01, P5-02, P5-03 |
| R-PRC-02 | UC-PRC-02 | B1, B3 | backend/prc/pricing-service.ts:97,127; backend/prc/pricing-routes.ts; frontend/src/App.tsx:295,858 | P5-02, P5-03 |
| R-PRC-03 | UC-PRC-03 | B1, B3 | backend/prc/pricing-service.ts:97,143,148,183; backend/prc/pricing-routes.ts:35; backend/ord/event-log.ts | P5-02, P5-04; finding checks P5-06 and P5-07 |
| R-PRC-04 | UC-PRC-04 | B3 (customer read); B1/B2 supply ownership facts | backend/prc/pricing-service.ts:127,135,190; backend/prc/pricing-routes.ts; frontend/src/App.tsx:1398 | P5-03; P5-06 demonstrates separate ledger bypass |
| R-PRC-05 | UC-PRC-05 | B1 | backend/prc/pricing-service.ts:148; backend/ord/order-service.ts:142; backend/ord/order-states.ts:93; frontend/src/App.tsx:886 | P5-04 |

| R-REG-02 | All external commands | B1-B3 preconditions | backend/server.ts:58 authentication middleware | Source inspection; no UI login run claimed |
| R-ORD-02 | Placement context | B1 | backend/ord/order-service.ts:69 | order.test.ts:149 |
| R-ORD-03 | Preparation context | B1 | backend/ord/order-service.ts:106 | order.test.ts:108 |
| R-ORD-04 | UC-DLV-01/03, UC-PRC-05 | B1-B3 | backend/ord/order-states.ts:59-106; order-service.ts:142 | handoff.test.ts:111; existing order.test.ts:44 has an error-message mismatch |
| R-ORD-05 | All ORD transitions and reassignment | B1, B3 | backend/ord/event-log.ts:27; order-service.ts:156 | order.test.ts:85,98; handoff.test.ts:47 |
| R-DASH-05 | Pickup/delivery UI guard dependency | B1, B2 | frontend/src/App.tsx; backend handoff guards remain authoritative | Backend guards verified; browser-button test not run |

Source lines identify entry points, not a claim of complete compliance. In particular, G1 affects R-DLV-02, G2 affects ledger permissions, G3 affects R-PRC-03/04 coverage, and G4 affects the history UI. The activities do not invent missing ledger rows or role-specific tabs.
