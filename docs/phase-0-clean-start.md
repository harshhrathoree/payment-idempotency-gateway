# Phase 0: clean start

**Goal:** someone can clone the project, follow the README and have it work.
**Commit:** `chore: make the project run cleanly from a fresh clone`

## What was wrong

| Problem | Fix |
|---|---|
| `npm start` pointed to a file that did not exist | Use `dist/src/server.js` |
| The README never said to generate the Prisma client | Added the step and a script |
| Port 5432 was already used by another project | Made the port configurable |
| `/health` returned 400 | Moved it above the rate limiter |
| 10 security warnings in packages | 6 fixed without breaking changes |

## Files

### `package.json`
**Change:** fixed `start`, added `generate`.
**Why the path was wrong:** `tsconfig.json` has `rootDir: "."`, so TypeScript keeps the `src` folder inside `dist`.

**Q: Why is generated code not in Git?**
It can always be rebuilt from the schema. If it were committed, the two could drift apart.

### `docker-compose.yml` and `.env.example`
**Change:** `"${POSTGRES_PORT:-5432}:5432"`.
**Meaning:** the left side is the port on your computer, the right side is inside the container. `:-5432` is the default.

**Q: Two containers both use port 5432. Why is there no clash?**
Each container has its own network. Only the port on the host must be unique.

### `src/app.ts`
**Change:** `/health` now comes before the rate limiter.

**Q: Why did `/health` fail before?**
Express runs middleware from top to bottom. The limiter needed a user ID, and a load balancer does not have one.

**Q: Should `/health` check the database?**
Use two checks. Liveness asks "is the process running?" and must stay simple. Readiness asks "can it serve requests?" and checks the database. If liveness checked the database, a short database problem could restart every server.

### `package-lock.json`
**Change:** `npm audit fix`, without `--force`.

**Q: `npm audit` still shows four warnings. Why did you leave them?**
They come from packages used by Prisma's command-line tool. I checked, and the running server did not load them. The only fix was a major Prisma upgrade, which deserves its own change and testing.

### `Readme.md`
**Change:** the missing setup step. It was rewritten later, in Phase 5.

## Check it

```bash
npm run build && npm start
curl localhost:3000/health
```
