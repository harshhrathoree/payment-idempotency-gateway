# Phase 3: Razorpay

**Goal:** prove "charged once" with a real payment company, not only our own database.
**Commit:** `feat: pay with Razorpay Test Mode and prove the charge happened once`

```text
Dashboard → our API → create ONE Razorpay order → customer pays in Checkout
                 our API ← "was it captured?" ← Razorpay
```

**Result:** 17 requests, 1 payment, 1 capture at Razorpay, ₹500 charged.

## Files

### `prisma/schema.prisma` and `..._add_payment_provider`
**What:** adds the provider, Razorpay's order ID (unique) and payment ID.

**Q: How did you add columns without breaking old rows?**
The provider has a default, `SIMULATED`, and the other columns may be empty. All 70 existing rows were kept.

**Q: What happens if new code runs before the migration?**
It asks for columns that do not exist, and requests fail. I saw this happen in development. Run the migration first, then deploy the code.

### `src/types/payment.ts`
**Change:** the new fields, so every layer agrees on them.

### `src/config/env.ts` and `.env.example`
**Change:** Razorpay settings. They are optional; without them only the simulated processor works.

**Q: Which Razorpay key can the browser see?**
The key ID is public, and Checkout needs it. The key secret stays on the server.

### `src/services/razorpay.service.ts`
**What:** the only file that calls Razorpay: create an order, list its payments.

**Q: What is the difference between an order and a payment?**
An order says what should be paid. A payment is one attempt to pay it. One order can have several failed attempts and one success.

**Q: Why is the timeout 8 seconds?**
The lock lasts 10. We must give up before another request can take the lock.

**Q: Does Razorpay stop duplicate orders for you?**
Its docs say a repeated `receipt` is rejected. I tested it in Test Mode, and it was accepted twice. So our own lock and unique rule are what guarantee one order.

### `src/services/payment.service.ts`
**Change:** starts a Razorpay payment, and `syncPayment` asks Razorpay what happened.

**Q: Creating the order timed out. Why is `FAILED` safe there?**
Nobody received the order ID, so nobody can pay it. A timeout while *charging* is different: that must stay `PENDING`.

**Q: What is reconciliation?**
Comparing our records with the payment company's and fixing differences. Here a button does it for one payment. In production a job would do it regularly.

### `src/repositories/payment.repository.ts`
**Change:** `markPaid`, which updates only if the payment is not already `SUCCESS`.

**Q: Why not read the status first and then update?**
Two callers could both read `PENDING`. One conditional `UPDATE` lets the database decide, so exactly one succeeds.

### `src/services/idempotency.service.ts` and `src/controllers/payment.controller.ts`
**Change:** accept `"provider": "razorpay"` and include the provider in the fingerprint. Requests without a provider still work, so old clients do not break.

### `src/routes/dashboard.routes.ts`
**Change:** `GET /config` returns the public key ID. `POST /payments/:id/sync` asks Razorpay.

### `src/server.ts`
**Change:** exits with an error if the port is in use. In Express 5, `listen` reports that error to its callback; the old code ignored it and logged "Server started".

### `web/src/RazorpayDemo.tsx`
**What:** opens Checkout, retries, and shows Razorpay's own count.

**Q: Checkout calls your success handler. Why not mark the payment paid there?**
The user controls the browser and could fake that call. Only our server decides, after asking Razorpay.

### `web/src/api.ts`, `web/src/App.tsx`, `web/src/shared.tsx`, `web/src/styles.css`
**Change:** the new API calls, the third panel, shared code and its colours.

## Check it

Add Test Mode keys to `.env` and restart the API. Click **Pay with Razorpay**, choose **Netbanking**, any bank, then **Success**. Retry as often as you like: "Captured at Razorpay" stays 1.
