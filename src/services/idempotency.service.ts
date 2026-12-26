import { randomUUID } from "node:crypto";
import { redis } from "../config/redis.js";
import { PaymentProvider } from "../types/payment.js";

const IDEMPOTENCY_TTL_SECONDS = 60 * 60; // 1 hour
const IDEMPOTENCY_LOCK_TTL_SECONDS = 10;

interface CachedResponse {
  statusCode: number;
  body: unknown;
  fingerprint: string;
}

// Identifies what was requested, so we can tell a real retry
// from the same key being reused for a different payment.
export function createFingerprint(
  provider: PaymentProvider,
  amount: number,
  currency: string
): string {
  return `${provider}:${amount}:${currency}`;
}

// Two users may pick the same idempotency key, so the user is part of every
// Redis key. Encoding stops a ":" inside a value from mixing up the parts.
function scopedKey(
  prefix: string,
  userId: string,
  idempotencyKey: string
): string {
  return `${prefix}:${encodeURIComponent(userId)}:${encodeURIComponent(idempotencyKey)}`;
}

function getRedisKey(userId: string, idempotencyKey: string): string {
  return scopedKey("idempotency", userId, idempotencyKey);
}

function getLockKey(userId: string, idempotencyKey: string): string {
  return scopedKey("idempotency:lock", userId, idempotencyKey);
}

export async function getCachedResponse(
  userId: string,
  idempotencyKey: string
): Promise<CachedResponse | null> {
  const cached = await redis.get(getRedisKey(userId, idempotencyKey));

  if (!cached) {
    return null;
  }

  return JSON.parse(cached) as CachedResponse;
}

export async function saveCachedResponse(
  userId: string,
  idempotencyKey: string,
  response: CachedResponse
): Promise<void> {
  await redis.set(
    getRedisKey(userId, idempotencyKey),
    JSON.stringify(response),
    "EX",
    IDEMPOTENCY_TTL_SECONDS
  );
}

// Returns a secret token that proves we own the lock,
// or null if another request already holds it.
export async function acquireLock(
  userId: string,
  idempotencyKey: string
): Promise<string | null> {
  const token = randomUUID();

  const result = await redis.set(
    getLockKey(userId, idempotencyKey),
    token,
    "EX",
    IDEMPOTENCY_LOCK_TTL_SECONDS,
    "NX"
  );

  return result === "OK" ? token : null;
}

// Our lock may have expired and now belong to another request, so delete it
// only if it still holds our token. Lua makes the check and delete one step.
const releaseLockScript = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

export async function releaseLock(
  userId: string,
  idempotencyKey: string,
  token: string
): Promise<void> {
  await redis.eval(
    releaseLockScript,
    1,
    getLockKey(userId, idempotencyKey),
    token
  );
}
