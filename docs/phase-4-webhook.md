# Phase 4: webhook

**Goal:** learn about a payment even if the customer closes the browser.
**Commit:** `feat: confirm Razorpay payments by webhook, applied only once`

A webhook is an HTTP request that Razorpay sends **to us** when something happens. It can be repeated, late or out of order, so the receiver must be idempotent too.

```text
Razorpay → check signature → save the event + mark paid (one transaction) → 200
```

## Files

### `prisma/schema.prisma` and `..._add_webhook_events`
**What:** one row per event. Razorpay's event ID is the primary key, and `deliveries` counts repeats.

**Q: How do you ignore a repeated event?**
The event ID is the primary key, so a second row is impossible. A repeat only raises the counter.

### `src/services/webhook.service.ts`
**What:** checks the signature, stores the event and marks the payment paid.

**Q: How do you know the message is from Razorpay?**
It signs the body with HMAC-SHA256 and a secret that only we share. I calculate the same signature and compare.

**Q: Why `timingSafeEqual` and not `===`?**
`===` stops at the first difference, so a closer guess takes slightly longer. An attacker could measure that. The safe version always takes the same time.

**Q: Why one transaction?**
Either both changes are saved or neither is. If the server crashes in between, Razorpay sends the event again and it is processed normally.

**Q: The signature is valid. Why still check the amount?**
The signature proves who sent it, not that it matches our payment.

**Q: What does `payment.failed` do?**
It is only recorded. The customer may try again on the same order, and Razorpay's docs say a failed event can be followed by a captured one.

**Q: Events arrive in the wrong order. What happens?**
A late failure cannot change a paid payment. A capture always wins, because the money has moved.

### `src/routes/webhook.routes.ts`
**What:** `POST /webhooks/razorpay`.

**Q: Why `express.raw()`?**
The signature covers exact bytes. Parsing the JSON and writing it again can change spacing, and a genuine signature would fail.

**Q: Why return 200 for events you ignore?**
Razorpay repeats failed deliveries. Its docs say that after 24 hours of failures the webhook is disabled.

### `src/app.ts`
**Change:** the webhook route comes before `express.json()`, so the body is still raw.

### `src/services/payment.service.ts`
**Change:** the sync reply now includes the webhook counts.

### `scripts/send-test-webhook.ts`
**What:** acts as Razorpay. It sends a signed event twice, then a changed copy.

**Q: How do you test webhooks without a public server?**
I sign a fake event with the same secret and send it to localhost. For a real delivery I need a tunnel, a public URL that forwards to my computer.

### `web/src/RazorpayDemo.tsx` and `web/src/api.ts`
**Change:** show how many times webhooks were delivered.

## Check it

Set `RAZORPAY_WEBHOOK_SECRET` in `.env` and restart the API. In the dashboard, start a new Razorpay payment with **Retry 5 times**, then run:

```bash
npx tsx scripts/send-test-webhook.ts
```
Expect 200, 200, 401.

**Not tested yet:** a real delivery from Razorpay through a tunnel. The steps are in the main README.
