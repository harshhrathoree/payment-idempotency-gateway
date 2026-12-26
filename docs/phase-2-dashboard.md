# Phase 2: dashboard

**Goal:** make the problem and the solution visible in a browser.
**Commit:** `feat: add dashboard showing the duplicate payment problem and the fix`

The red panel sends 5 requests with 5 different keys: 5 payments, ₹2,500. The green panel sends many requests with one key: 1 payment, ₹500.

## API files

### `src/routes/dashboard.routes.ts`
**What:** `GET /api/v1/payments?userId=` lists a user's payments. Phase 3 added two more routes here.

**Q: The user has no payments. Why 200 and not 404?**
"None" is a valid answer to "which payments?". 404 is for one specific item that does not exist.

**Q: Is taking `userId` from the URL secure?**
No. Anyone can change it and read another user's data. This is called IDOR, Insecure Direct Object Reference. It is a known limit of this demo; real login would fix it.

### `src/app.ts`
**What:** connects the route and adds one JSON error handler, last.

**Q: How does Express know it is an error handler?**
It has four parameters: error, request, response, next.

**Q: What if an async route throws?**
Express 5 sends a rejected promise to the error handler. In Express 4 you had to call `next(err)` yourself.

**Q: Why hide the real error on a 500?**
Stack traces show attackers file paths and libraries. The full error goes to our log.

### `src/repositories/payment.repository.ts`
**Change:** `listPayments`, newest first, at most 50.

**Q: How would you add more pages?**
Cursor pagination: ask for rows older than the last one seen. Offset pagination gets slower on later pages, because the database still reads the skipped rows.

## Dashboard files

### `web/index.html` and `web/src/main.tsx`
**What:** an almost empty page, and the code that starts React inside it.

### `web/vite.config.ts`
**What:** runs the page on port 5173 and forwards `/api` to port 3000.

**Q: What problem does the proxy solve?**
A page may not read replies from another origin, and a different port is a different origin. With the proxy, the browser sees only one.

### `web/src/api.ts`
**What:** all calls to the API.

**Q: Who creates the idempotency key?**
The client, once per payment the customer wants. `sendPayment` receives the key and never creates one, or every retry would be a new payment.

**Q: What if no reply arrives?**
We cannot know whether the customer was charged. The only safe action is to retry with the same key.

### `web/src/shared.tsx`
**What:** the `usePayments` hook and the shared table and summary. It was split out of `App.tsx` in Phase 3, when a third panel needed the same code.

**Q: What is a custom hook?**
A function that shares state logic between components. Each use gets its own state.

**Q: Why `setAttempts(previous => ...)`?**
Several replies can arrive together. This form always starts from the newest value, so none is lost.

### `web/src/App.tsx`
**What:** the page with the problem and solution panels.

**Q: Tell me about a confusing bug you solved.**
"Send 10 at once" sometimes showed ten successes where I expected nine conflicts. Each took 3 seconds, but a conflict takes milliseconds. The other panel was sending too, and a browser opens only about 6 connections per server, so requests waited and arrived after the payment had finished. Now only one panel can send at a time.

### `web/src/styles.css`
**What:** the look. CSS Grid gives two columns on a laptop and one on a phone.

### `web/package.json`, `web/package-lock.json` and `web/tsconfig.json`
**What:** the dashboard's own libraries, their exact versions, and TypeScript settings, separate from the API.

## Check it

Run the API and, in `web/`, `npm run dev`. Open http://localhost:5173 and click both panels.
