# Eat-From-Home-HK

To test the code yourself so far, here's what to do:

first open a temrinal (git bash is what i recommend) and enter this:
    `cd backend`
    `npm install`
    `npm run dev`

This basically 'activates' the backend code i made (without this par, you wont be able to properly use the aapi calls and thus wont be able to login). 
You should see  something like this:
    `LeChef REG: http://localhost:3001`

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

