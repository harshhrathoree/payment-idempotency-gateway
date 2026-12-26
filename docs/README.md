# Project documentation

Read these in order. Each page explains every file it covers: what it does, why it exists, and the interview questions it can lead to.

| Page | Covers |
|---|---|
| [Foundation](foundation.md) | The original parts: settings, logs, metrics, rate limiter, Docker, scripts |
| [Phase 0: clean start](phase-0-clean-start.md) | Making the project run from a fresh clone |
| [Phase 1: idempotency](phase-1-idempotency.md) | The core: cache, lock, database rule |
| [Phase 2: dashboard](phase-2-dashboard.md) | React page that shows the problem and the solution |
| [Phase 3: Razorpay](phase-3-razorpay.md) | Real orders and payments in Test Mode |
| [Phase 4: webhook](phase-4-webhook.md) | Signed messages from Razorpay, applied once |
| [Phase 5: tests and CI](phase-5-tests-and-ci.md) | Proving it works, automatically |
| [Decisions](decisions.md) | "Why this and not that?" with trade-offs |

There is also a longer [study guide (PDF)](project-guide.pdf) with the full source code beside each explanation. Download [the HTML version](project-guide.html) for its quiz mode.
