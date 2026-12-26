# Decisions: why this and not that?

Each answer gives the choice, the reason, and when the other option would be better. That last part is what interviewers look for.

## Idempotency

**Q: Why an idempotency key, and not "same user and amount within a minute"?**
A customer may really want to pay ₹500 twice. Only the client knows whether this is a retry or a new payment, so it says so with a key.

**Q: Why does the client create the key, and not the server?**
If the reply is lost, a client with its own key can still retry safely. *Other option:* the server creates an order first and its ID acts as the key. That is better for a shop with a cart.

**Q: Why Redis and PostgreSQL? Is one not enough?**
PostgreSQL alone is enough to be **correct**. Redis answers finished retries quickly, turns away concurrent ones early, and holds the shared rate limit. *Other option:* for a small service I would seriously consider PostgreSQL only, because there is less to run.

**Q: Why a Redis lock, and not a PostgreSQL lock?**
`SELECT ... FOR UPDATE` needs an existing row, and a new payment has none. An advisory lock would work, but it holds a database connection during a slow external call. A Redis lock does not, and it expires by itself.

**Q: Why a simple lock and not Redlock?**
Redlock uses several independent Redis servers to survive the loss of one. Here the database is the real guarantee, so the lock only avoids wasted work.

**Q: Why return 409 and not make the client wait?**
Waiting keeps connections open, and many retries could use them all. A 409 is quick and clear. *Other option:* waiting is friendlier when the work takes only milliseconds.

**Q: Why a readable fingerprint and not a hash?**
There are only three short fields, and `RAZORPAY:50000:INR` is easy to debug. *Other option:* with many or sensitive fields I would store a SHA-256 hash.

## Rate limiting

**Q: Why a token bucket and not a fixed window?**
A fixed window can allow double the limit around the moment it resets. A token bucket allows a short burst and still controls the long-term rate.

**Q: Why Lua and not `MULTI`/`EXEC`?**
A Redis transaction cannot use a value it has just read to decide what to write next. The limiter must do exactly that.

## Data

**Q: Why PostgreSQL and not MongoDB?**
Payments need fixed structure, unique rules and transactions, which are PostgreSQL's strengths. MongoDB also has unique indexes and transactions, but its flexible documents bring little benefit here.

**Q: Why Prisma and not plain SQL?**
Typed queries and managed migrations. *Trade-off:* an extra build step and less control over the SQL. For complex reports I would write SQL.

**Q: Why whole paise in a `BIGINT`, and not a decimal?**
Whole numbers are exact, and Razorpay also uses paise. A `NUMERIC` column is exact too, but JavaScript numbers are not: `0.1 + 0.2` is not `0.3`.

**Q: Why UUIDs and not 1, 2, 3?**
Any server can create one without asking the database, and nobody can guess the next. *Trade-off:* they are larger, and random ones make indexes less compact.

## Razorpay

**Q: Why a webhook and a direct check?**
A webhook is fast and works when the browser is closed, but it can be lost. A direct check always works but must be asked for. Together they cover each other.

**Q: Why ask Razorpay's API, and not verify the Checkout signature?**
Both are safe. The API also tells me the amount, the status and how many payments were captured, which is the proof this project needs. *Other option:* the signature check avoids one network call.

**Q: Why no Razorpay SDK?**
The project makes two simple calls and one signature check. Node's `fetch` and `crypto` do that with nothing extra to update. *Other option:* with many Razorpay features, the SDK saves work.

**Q: Why process the webhook at once, and not through a queue?**
The work is a few quick database queries, well inside Razorpay's 5 second limit. *Other option:* a queue is better when handling is slow or traffic is high.

**Q: Why no background worker for `PENDING` payments?**
To keep the demo small: the webhook and the check button cover it. A real product needs the worker.

## API and code

**Q: Why Express and not NestJS or Fastify?**
It is small and widely known, so the idempotency logic stays visible. NestJS gives structure for large teams. Fastify is usually faster, but here the wait for the processor dominates.

**Q: Why controller, service and repository layers?**
Each has one job: HTTP, business rules, database. *Trade-off:* more files. For a tiny script I would not do it.

**Q: Why 202 for `PENDING` and not 200?**
202 means "accepted, but not finished", which is exactly true.

**Q: Why 201 when a payment fails?**
The payment *record* was created, and `status` gives the result. Some APIs return 402. Either works if it is documented.

## Dashboard

**Q: Why React and Vite, and not plain HTML?**
Three panels share the same logic and update as replies arrive, which React handles well. *Trade-off:* a build step and more packages. Plain HTML would also have worked.

**Q: Why Vite and not Next.js?**
The page needs no server rendering or search ranking, and the API already exists.

**Q: Why a proxy and not CORS headers?**
It needs one line of settings and no change to the API. In production I would serve both from one domain.

**Q: Why no Redux?**
Each panel has its own small state. `useState` and one custom hook are enough.

## Testing

**Q: Why Node's test runner and not Jest or Vitest?**
It is built in and handles these tests well. *Other option:* Vitest offers more, such as a rich watch mode and component testing.

**Q: Why GitHub Actions?**
The code is already on GitHub, and it can start PostgreSQL and Redis for the tests.

## Left out on purpose

**Q: Why no login?**
The project shows one idea, and login would hide it. It is the first thing I would add: today anyone can claim to be any user.

**Q: Why no Kafka or microservices?**
One service and one database solve this problem. I would add a queue when payments must be processed in the background or other systems need the events.
