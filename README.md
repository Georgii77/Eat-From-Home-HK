# Eat-From-Home-HK

To test the code yourself so far, here's what to do:

first open a temrinal (git bash is what i recommend) and enter this:
    `cd backend`
    `npm install`
    `npm run dev`

This basically 'activates' the backend code i made (without this par, you wont be able to properly use the aapi calls and thus wont be able to login). 
You should see  something like this:
    `LeChef REG: http://localhost:8080`

Make sure to keep this terminal open, and now the next step is to open another git bash terminal adn run this:
    `cd frontend`
    `npm install`
    `npm run dev`

This part basically runs the frontend part and with that you'll see the UI.
You should then get something like this:
    `Local: http://localhost:5173/`

Just copy that link and paste it on a web browser, and you should be able to test everything that ive made this far.



## Tests and type-check

Run from `./backend`:
```powershell or bash
npx tsx --test ord/order.test.ts dlv/dispatch.test.ts dash/dash.test.ts
```

The tests cover nearest/tie selection for the couriers, rejecting dispatch before `ready`, decline and re-offer behavior, no-courier queue retry, role restrictions, single active assignment, duty-off guards, and operator reset.


## Platform requirements

- Node.js 22 or newer and npm (tested with Node 22.23)
- Windows: run the commands below in Git Bash
- Python 3 with Lizard 1.26.1 (`pip install lizard==1.26.1`), only to reproduce the metrics
- Optional: Docker and Docker Compose (`docker compose up --build` from the repository root)

## Running the characterisation tests

From `./backend`, after `npm install`:

```bash
# characterisation tests of each refactoring
npx tsx --test ord/order-visibility.test.ts                   # R1: OrderService visibility (6 tests)
npx tsx --test dash/dash.test.ts                              # R2: Reset cleanup (10 tests)
npx tsx --test ord/order-permissions.characterization.test.ts # order access rules (4 tests)

# RVW module
npx tsx --test rvw/review.test.ts                             # ratings and averages (5 tests)

# all backend tests
npx tsx --test ord/*.test.ts dlv/*.test.ts dash/*.test.ts prc/*.test.ts rvw/*.test.ts reg.test.ts restaurant.test.ts
```

To check that a refactoring preserves behaviour, run its tests on the commit
before it and on the refactoring commit. Example for R1:

```bash
git checkout 3c5c1cd
git checkout 7e41a19 -- backend/ord/order-visibility.test.ts   # bring in the R1 tests
(cd backend && npm install && npx tsx --test ord/order-visibility.test.ts)
git reset --hard
git checkout a09d293                                            # refactor(R1)
(cd backend && npx tsx --test ord/order-visibility.test.ts)
```

## Reproducing the metrics

From the repository root, with the same configuration for every snapshot:

```bash
lizard backend frontend/src -x "*/node_modules/*" --xml > docs/metrics/<snapshot>/lizard.xml
```

Snapshots: `docs/metrics/phase3`, `docs/metrics/phase4-refactored`, `docs/metrics/phase4`.
