# Phase 1: correct idempotency

**Goal:** every retry gets the right answer, not only "no duplicate".
**Commit:** `fix: return the right answer for every idempotent retry`

The first version never created duplicates. But some retries got another user's payment, or a 500.

```text
validate → cache → lock → database → charge → cache the reply → unlock
```

## What changed for the client

| Situation | Before | After |
|---|---|---|
| Two users send the same key | The second sees the first user's payment | Each gets their own |
| Same key, different amount | 201 with the old payment | 422 |
| Retry after Redis lost the reply | 500 | The original payment |
| Retry 11 s into a 12 s payment | 500 | 202, same payment |
| Server killed mid-payment, then retry | 500 | 202, same payment |

## Files

### `src/services/idempotency.service.ts`
**What:** the cache and the lock, both in Redis.

- The **user is part of every key**: `idempotency:<user>:<key>`.
- The **lock** is `SET key token EX 10 NX`: only if free, and removed after 10 seconds.
- The **token** proves who owns the lock.
- The **fingerprint** (such as `SIMULATED:50000:INR`) describes what was asked for.

**Q: Explain `SET ... NX EX`.**
`NX` sets the key only if it does not exist, so one caller wins. `EX 10` deletes it after 10 seconds, so a crashed server cannot block a payment forever. Both happen in one atomic command.

**Follow-up: Why not `SETNX` and then `EXPIRE`?**
A crash between the two would leave a lock that never expires.

**Q: Why does the lock need a token?**
Request A is slow and its lock expires. B takes the lock. Without a token, A would finish and delete B's lock.

**Follow-up: Why release it with Lua?**
Between a separate `GET` and `DEL`, the lock could change owner. Lua makes both one step.

### `src/controllers/payment.controller.ts`
**What:** runs the whole flow in order.

**Q: Why validate before the lock?**
Bad requests should not use the cache or hold a lock.

**Q: Why look in the database after taking the lock, and not before?**
Before the lock, another request could finish between my look and my lock. My "not found" would be out of date. This pattern is called double-checked locking.

**Q: Why is `PENDING` never cached?**
It is expected to change. A cached copy would show an old status for an hour.

**Q: Why 409 in one case and 422 in the other?**
409 means "still running, retry soon with the same key". 422 means "this request is wrong, retrying will not help".

**Q: Why `isSafeInteger` and not `isInteger`?**
JavaScript cannot store every whole number above 9,007,199,254,740,991. The old code accepted `9007199254740993` and saved a different amount.

### `src/services/payment.service.ts`
**What:** saves `PENDING`, charges, then saves the result.

**Q: Why save before charging?**
If the server crashes during the charge, a record shows that something needs checking.

**Q: Why not put everything in one database transaction?**
A transaction cannot undo a charge at another company, and it would hold a database connection while waiting.

### `src/repositories/payment.repository.ts`
**What:** the payment queries. `createPayment` returns `null` if the key was already used.

**Q: Why catch error `P2002`?**
It is Prisma's code for a broken unique rule. If two inserts race, the loser returns the existing payment. I tested 20 payments at once with no lock: one charge, 19 got the existing payment.

## Check it

```bash
npm run dev
npx tsx scripts/concurrent-payment.ts
```
Expect 1 success and 99 "already processing".
