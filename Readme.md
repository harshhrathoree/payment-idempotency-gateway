# Payment Idempotency Gateway

A payment API that charges a customer **once**, however many times the same request is sent.

A customer taps Pay. The server charges them, but the reply is lost on a bad network, so the app sends the request again. Without protection, the customer pays twice. This project shows that problem, the solution, and proof from Razorpay's own records.

![Dashboard: without a shared key, 5 requests charge ₹2,500. With one key, 10 requests charge ₹500. With Razorpay, 6 requests lead to 1 captured payment.](docs/images/dashboard.png)

## How it works

The client creates one `Idempotency-Key` per payment and sends the same key with every retry.

```text
validate → cached reply? → lock → already in database? → charge → cache the reply → unlock
```

| Layer | Stops | If it fails |
|---|---|---|
| Redis cache, 1 hour | Retries after the payment finished | The database lookup finds the payment |
| Redis lock, 10 seconds | Requests with the same key at the same time | The unique rule still blocks a second row |
| PostgreSQL `UNIQUE(user_id, idempotency_key)` | Any duplicate, always | This is the final guarantee |

**Redis coordinates requests. PostgreSQL guarantees correctness.**

### What the API replies

| Situation | Status |
|---|---|
| Payment finished (`SUCCESS` or `FAILED`) | 201 |
| Payment started, result not known yet (`PENDING`) | 202 |
| Retry of a finished payment | 201 with the original payment |
| Same key while the first request is running | 409: retry soon with the same key |
| Same key with a different amount, currency or provider | 422 |
| Too many requests from one user | 429 |

### Razorpay

1. `POST /api/v1/payments` with `"provider": "razorpay"` creates **one** Razorpay order.
2. The customer pays in Razorpay Checkout.
3. The server finds out in two independent ways: it **asks Razorpay** (`POST /api/v1/payments/:id/sync`), and Razorpay **sends a webhook** (`POST /webhooks/razorpay`).

The browser's word is never trusted. Webhooks must have a valid signature over the raw body, and each event is stored under Razorpay's event ID, so a repeated delivery changes nothing.

## Run it

You need Docker and Node.js 24.

```bash
cp .env.example .env
docker compose up -d postgres redis
npm install
npm run generate
npx prisma migrate deploy
npm run dev
```

If port 5432 is already in use, change `POSTGRES_PORT` **and** the port in `DATABASE_URL` in `.env`.

In a second terminal:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173.

### Try Razorpay (optional, no real money)

1. In the Razorpay dashboard, switch on **Test Mode** and create API keys.
2. Put `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env`, then restart the API.
3. Click **Pay with Razorpay**, choose **Netbanking**, pick a bank and press **Success**.
4. Click the retry buttons. "Captured at Razorpay" stays at 1.

### Try the webhook without a tunnel

Set `RAZORPAY_WEBHOOK_SECRET` in `.env` to any long random text and restart the API. In the dashboard, click **Start a new payment**, then **Retry 5 times** to create an unpaid order. Then run:

```bash
npx tsx scripts/send-test-webhook.ts
```

It sends a signed event twice, then a changed copy. The first marks the payment paid, the second changes nothing, and the third gets 401. Click **Check with Razorpay** to see the delivery count. "Captured at Razorpay" stays 0, because this event is fake.

### Receive a real webhook

Razorpay cannot reach `localhost`, so you need a tunnel: a public URL that forwards to your computer. Razorpay's docs suggest [zrok](https://netfoundry.io/docs/zrok/get-started/) and block some others, including `ngrok.io`.

1. Start a tunnel to port 3000.
2. In Razorpay (Test Mode), add a webhook with the URL `https://<your-tunnel>/webhooks/razorpay`, the same secret as in `.env`, and the events `payment.captured` and `payment.failed`.
3. Pay in the dashboard.

The tunnel puts this API on the internet and it has no login. Use it only with Test Mode keys and stop it when you finish.

## Tests

```bash
npm test
```

Ten tests run the real app against real PostgreSQL and Redis: retries, 100 requests at once, two users with one key, a changed amount, a lost cache, and webhooks that are repeated, forged, wrong or out of order. GitHub Actions runs the same tests on every push.

More scripts: `npx tsx scripts/concurrent-payment.ts`, and k6 load tests such as `k6 run scripts/load-test.js`.

## Load test results

Measured on one laptop. These are not production numbers.

| Test | Result |
|---|---|
| 100 requests at once, same key | 1 payment, 99 conflicts |
| 100 users for 30 seconds | 1000 payments, about 32 per second, p95 3.2 s |
| Rate limiter alone, 10 seconds | About 11,600 requests per second, 3,499 allowed |

The payment rate is limited by the simulated 3 second processor, not by the server. The limiter allows 3000 requests at once and refills 50 per second, so about 3,500 in 10 seconds is the expected result.

## Project structure

```text
src/
  app.ts, server.ts      middleware order, start-up
  routes/                payments, dashboard, webhook
  controllers/           the idempotency flow
  services/              locks and cache, payments, Razorpay, webhooks
  repositories/          all payment queries
  middleware/            token bucket rate limiter (Redis + Lua)
  config/                settings, database, Redis, logs, metrics
prisma/                  database schema and migrations
web/                     React dashboard
tests/                   integration tests
scripts/                 load tests and the test webhook sender
docs/                    a page per phase, decisions, study guide
```

Logs are JSON (Pino). Metrics are at `/metrics`; `docker compose up -d` also starts Prometheus (port 9090) and Grafana (port 3001).

## Documentation

[docs/](docs/README.md) explains every file, phase by phase, with interview questions. [Decisions](docs/decisions.md) covers why each tool and approach was chosen over the alternatives.

## Known limits

This is a demo of one idea, so these are left out on purpose:

- **No login.** `userId` comes from the request, so anyone can claim to be anyone.
- **No background reconciliation.** A payment left `PENDING` by a crash waits for a webhook or the "Check with Razorpay" button. A simulated one stays `PENDING`.
- **If Redis is down, requests hang** while the client reconnects.
- **No refunds.**
