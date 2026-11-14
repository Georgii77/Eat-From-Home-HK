# Member 5 explanation and review notes

Use these notes to rehearse with the actual diagrams and source; they are not a claim that a live demonstration occurred.

## A 90-second explanation

1. Show B1: only placed may be customer-cancelled; staff accept/reject their own restaurant orders. Accepted work is prepared FIFO. Ready starts DLV. Pickup and delivery require the assigned courier. Delivered may later be refunded only by an operator.
2. Show B2: there are four courier states. A pending offer is still idle, with offeredOrderId blocking a second offer. Acceptance sets assigned; pickup carrying; delivery idle. Carrying cannot go offline. Assigned cannot go offline either in the current source. Decline and operator reassignment release the old courier offline.
3. Show B3: the successful ready route invokes orderReady. Without an idle courier the order remains queued. Availability notification retries the queue. Delivery first changes ORD, then releases the courier/retries, then invokes PRC's recordDelivery. The customer later reads history/summary; it is not pushed.
4. Point to a requirement and method in TRACEABILITY.md. Explain G1-G4 openly; do not claim a failing feature works.

## Why these decisions and what alternatives exist

- One reserved offer per courier prevents competing offers without inventing a fifth state. An explicit offered state is a possible alternative; it is absent from the current four-state contract.
- Separate pickup and delivery commands enforce real lifecycle guards. A generic status setter for couriers could bypass assignment checks; current handoffs coordinate ORD and DLV instead.
- The implemented Observer availability callback retries the dispatch queue immediately. Polling is a possible alternative, but adds periodic timing and delayed retry. Pattern ownership/rationale belongs to Member 2; do not claim Member 5 implemented it.
- Typed refund entries preserve charge history. Overwriting or deleting the charge loses the audit trail. Refund amount is positive and its type determines subtraction.
- Backend history filtering enforces ownership even if a client requests another ID. Client-only hiding is insufficient; the raw ledger endpoint currently demonstrates exactly that missing guard.
- Straight-line grid selection is fixed by the requirements, not an optimization choice. Current Haversine selection must be reconciled; do not justify changing the required rule as a discretionary improvement.

## Local evidence to show

- P5-01: 12.00 subtotal gives 20.49 charge; 20.00 gives 26.49 without surcharge.
- P5-02 and P5-05: complete handoffs/summary and no-courier retry.
- P5-03 and P5-04: own history, denied other summary, operator refund and duplicate refusal.
- P5-06/P5-07 reproduce defects; they are not compliance passes.
- Existing suite: 42 passed / 3 failed, details in verification/README.md.

Before submission, reason through each diagram, have the DLV/PRC owners verify their contracts, resolve or explicitly disclose discrepancies, and write an accurate contribution and AI statement. No review approval has been claimed for anyone.
