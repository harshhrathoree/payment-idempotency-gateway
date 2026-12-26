# Phase 5: tests and CI

**Goal:** prove it works, and notice quickly if a later change breaks it.
**Commit:** `test: add integration tests and CI, and rewrite the README`

## Files

### `tests/idempotency.test.ts`
**What:** ten tests that run the real app against real PostgreSQL and Redis, in about three seconds.

| Payments | Webhooks |
|---|---|
| A retry returns the same payment | 10 deliveries at once are applied once |
| 100 requests at once create one | A wrong signature changes nothing |
| Two users can use the same key | A wrong amount changes nothing |
| Another amount is refused | Failed, then paid, then a late failure |
| A retry works after the cache is lost | An unknown order still gets 200 |

**Q: Why not mock Redis and PostgreSQL?**
The important behaviour is atomic locks and unique rules under load. A mock would only repeat my own assumptions.

**Q: Unit test or integration test: what is the difference?**
A unit test checks one function alone. An integration test checks that parts work together. The risk here is between the parts, so I chose integration tests.

**Q: How do you know the tests are any good?**
I broke the code on purpose in five ways. Four were caught. In the fifth, I removed the database lookup, and the unique rule still protected the payment. This technique is called mutation testing.

**Q: How do tests stay independent?**
Each uses a new random user, and the file deletes its own rows at the end.

### `package.json`
**Change:** `npm test`, using Node's built-in test runner.

### `.github/workflows/ci.yml`
**What:** on every push and pull request, a clean machine builds everything and runs the tests.

**Q: What is continuous integration?**
Every change is built and tested automatically, so problems are found in minutes.

**Q: How does CI get a database?**
Service containers: GitHub starts PostgreSQL and Redis next to the job. Health checks make sure they are ready first.

**Q: Does CI need the Razorpay keys?**
No. Webhook tests sign their own events with a test secret, so no real secret is stored there.

### `Readme.md`
**What:** the problem, the solution, how to run it, and the known limits.

**Q: Why write down the limits?**
It shows what was left out on purpose, and saves the reader from finding out the hard way.

### `docs/`
**What:** these pages, the study guide and the dashboard screenshot.

## Check it

```bash
docker compose up -d postgres redis
npm test
```
