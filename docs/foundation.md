# Foundation

The parts that existed before the improvement phases. Everything else is built on them.

## Settings and connections

### `src/config/env.ts`
**What:** Reads environment variables once and gives the code one typed object.
**Why:** Settings change between laptop and server; code should not. Secrets stay out of Git.

**Q: Where do you keep secrets?**
In environment variables. Locally they are in `.env`, which Git ignores. In production I would use a secret manager. `.env.example` lists the names without real values.

**Q: What is weak in this file?**
Values are not checked at start-up. A typo in `PAYMENT_PROCESSOR_RESULT` is accepted and behaves like a timeout, and a delay of `0` becomes 3000 because `0 || 3000` is `3000`.

### `src/config/prisma.ts`
**What:** Creates one shared database client.
**Why one:** Each client owns a connection pool. One client per request would use up PostgreSQL's connections.

**Q: What is a connection pool?**
A set of open database connections that requests borrow and return. Opening a new one for each request is slow.

### `src/config/redis.ts`
**What:** Creates one shared Redis connection for the cache, the lock and the rate limiter.

**Q: What happens when Redis goes down?**
Today requests wait while the client reconnects. In a test, no reply came within 45 seconds. I would add short timeouts and let the database rule protect payments meanwhile.

### `src/config/check-connections.ts`
**What:** Sends `SELECT 1` to PostgreSQL and `PING` to Redis before the server starts.

**Q: Why check at start-up?**
To fail fast. A server that starts without its database looks healthy but fails every request.

## Seeing what the system does

### `src/config/logger.ts`
**What:** A Pino logger that writes one JSON object per line.

**Q: Why JSON logs and not `console.log`?**
Tools can search JSON by field, such as all errors for one `userId`. Plain text needs guessing with text search.

### `src/config/metrics.ts`
**What:** Counters and a histogram that Prometheus reads from `/metrics`.

**Q: What is the difference between a counter and a histogram?**
A counter only goes up, like total payments. A histogram groups measurements into ranges, so I can estimate percentiles such as p95.

**Follow-up: Why not add `userId` as a label?**
Every user would create a new time series, and Prometheus would run out of memory. This is called high cardinality.

### `prometheus.yml`
**What:** Tells Prometheus to read `/metrics` every five seconds.

**Q: Does the app push its metrics?**
No, Prometheus pulls them. If a pull fails, that itself shows the app is down.

## Protecting the API

### `src/middleware/rate-limit.middleware.ts`
**What:** A token bucket per user: 3000 tokens, refilled at 50 per second. An empty bucket gives 429.

**Q: Why does this need Redis?**
With several API servers, a counter in memory would give each user a separate limit on every server. Redis gives one shared count.

**Q: Why a Lua script?**
The limiter reads, calculates and writes. Two servers could both use the last token. Redis runs a script as one step, so that cannot happen.

**Q: Can it be bypassed?**
Yes. The user ID is not verified, so a caller can send a different one each time. Login would fix that.

## Payment basics

### `src/routes/payment.routes.ts`
**What:** Connects `POST /payments` to the controller. Routes only decide which URL goes where.

### `src/services/payment-processor.service.ts`
**What:** A pretend processor with a configurable delay and result.

**Q: Why keep it now that Razorpay works?**
Tests and load tests need to be fast, free and repeatable. It can also produce a timeout whenever I want one.

### `src/types/payment.ts`
**What:** The shapes shared by all layers, such as `"PENDING" | "SUCCESS" | "FAILED"`.

**Q: Do these types protect you from bad requests?**
No. They disappear when the code is compiled. The controller checks real values at runtime.

## Project setup

### `docker-compose.yml`
**What:** Starts PostgreSQL, Redis, Prometheus and Grafana with one command.

**Q: What is a volume for?**
Data inside a container is lost when the container is removed. The `postgres_data` volume keeps it.

### `prisma.config.ts`
**What:** Tells Prisma's command line where the schema, migrations and database are.

### `prisma/migrations/`
**What:** Every database change as SQL, applied in order, so all databases match. `migration_lock.toml` records that they are for PostgreSQL.

**Q: Why can the `add_idempotency_key` migration fail?**
It adds a required column without a default. If the table already has rows, PostgreSQL does not know what to put there.

### `tsconfig.json`
**What:** TypeScript settings. `strict` turns on the most useful checks, including null checks.

### `package.json` and `package-lock.json`
**What:** The first lists libraries and commands. The second pins exact versions, so `npm ci` installs the same thing everywhere.

### `.gitignore` and `.env.example`
**What:** One keeps secrets and generated files out of Git. The other shows which settings are needed.

## Scripts

| File | What it shows |
|---|---|
| `scripts/concurrent-payment.ts` | 100 requests at once with one key give one payment |
| `scripts/test-db-uniqueness.ts` | PostgreSQL alone rejects a duplicate |
| `scripts/load-test.js` | 100 users paying for 30 seconds (k6) |
| `scripts/idempotency-load-test.js` | One payment and 99 conflicts, as a k6 check |
| `scripts/rate-limit-load-test.js` | The limiter on the payment endpoint (k6) |
| `scripts/rate-limit-only-test.js` | The limiter alone (k6) |
| `scripts/test-rate-limit.ts` | Sends 3100 requests to go over the limit |

**Known quirks:** `idempotency-load-test.js` uses a fixed key, so a second run within an hour is answered from the cache and fails its check. `test-rate-limit.ts` can report no rejections, because the bucket refills while the requests are still arriving.

**Q: The load test shows about 32 payments per second. Is the server slow?**
No. 100 users each wait about 3 seconds for the pretend processor, so about 33 per second is the maximum. The test measures the delay, not the server.
