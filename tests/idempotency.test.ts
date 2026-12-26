// Runs the real app against real PostgreSQL and Redis.
// Mocks would not show how locks and unique rules behave under load.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

// Set before the app is loaded. dotenv never replaces existing values.
process.env.PAYMENT_PROCESSOR_RESULT = "SUCCESS";
process.env.PAYMENT_PROCESSING_DELAY_MS = "300";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
process.env.LOG_LEVEL = "silent";

const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/config/prisma.js");
const { redis } = await import("../src/config/redis.js");

const PREFIX = `test-${randomUUID().slice(0, 8)}`;
const newUser = () => `${PREFIX}-${randomUUID().slice(0, 8)}`;

let server: Server;
let baseUrl: string;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await prisma.webhookEvent.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.payment.deleteMany({ where: { userId: { startsWith: PREFIX } } });
  await prisma.$disconnect();
  await redis.quit();
  server.closeAllConnections();
  server.close();
});

async function pay(userId: string, key: string, amount = 50000) {
  const response = await fetch(`${baseUrl}/api/v1/payments`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ userId, amount, currency: "INR" }),
  });

  const body = await response.json();

  return { status: response.status, id: body.payment?.id as string | undefined };
}

const countPayments = (userId: string) =>
  prisma.payment.count({ where: { userId } });

test("a retry returns the same payment", async () => {
  const user = newUser();
  const first = await pay(user, "key");
  const retry = await pay(user, "key");

  assert.equal(first.status, 201);
  assert.deepEqual(retry, first);
  assert.equal(await countPayments(user), 1);
});

test("100 requests at once create one payment", async () => {
  const user = newUser();
  const results = await Promise.all(
    Array.from({ length: 100 }, () => pay(user, "key"))
  );

  const ids = new Set(results.map((r) => r.id).filter(Boolean));

  assert.equal(ids.size, 1);
  assert.equal(await countPayments(user), 1);
  assert.ok(results.every((r) => r.status === 201 || r.status === 409));
});

test("two users can use the same key without seeing each other", async () => {
  const [alice, bob] = [newUser(), newUser()];
  const first = await pay(alice, "same-key");
  const second = await pay(bob, "same-key");

  assert.equal(second.status, 201);
  assert.notEqual(second.id, first.id);
});

test("the same key with another amount is refused", async () => {
  const user = newUser();
  await pay(user, "key", 50000);

  assert.equal((await pay(user, "key", 90000)).status, 422);
  assert.equal(await countPayments(user), 1);
});

test("a retry still works after Redis loses the saved reply", async () => {
  const user = newUser();
  const first = await pay(user, "key");

  assert.equal(await redis.del(`idempotency:${user}:key`), 1);
  assert.deepEqual(await pay(user, "key"), first);
  assert.equal(await countPayments(user), 1);
});

// --- Razorpay webhooks. Signed here, so no Razorpay account is needed. ---

async function createRazorpayPayment() {
  return prisma.payment.create({
    data: {
      userId: newUser(),
      idempotencyKey: "key",
      amount: 50000n,
      currency: "INR",
      status: "PENDING",
      provider: "RAZORPAY",
      providerOrderId: `order_${randomUUID()}`,
    },
  });
}

function webhookBody(orderId: string | null, status = "captured", amount = 50000) {
  return JSON.stringify({
    event: `payment.${status}`,
    payload: {
      payment: {
        entity: {
          id: "pay_test",
          order_id: orderId,
          amount,
          currency: "INR",
          status,
        },
      },
    },
  });
}

const sign = (body: string) =>
  createHmac("sha256", "test-webhook-secret").update(body).digest("hex");

async function deliver(body: string, eventId: string, signature = sign(body)) {
  const response = await fetch(`${baseUrl}/webhooks/razorpay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Razorpay-Signature": signature,
      "X-Razorpay-Event-Id": eventId,
    },
    body,
  });

  return response.status;
}

const newEvent = () => `${PREFIX}-${randomUUID()}`;
const statusOf = async (id: string) =>
  (await prisma.payment.findUniqueOrThrow({ where: { id } })).status;

test("a webhook delivered 10 times at once is stored and applied once", async () => {
  const payment = await createRazorpayPayment();
  const body = webhookBody(payment.providerOrderId);
  const eventId = newEvent();

  const codes = await Promise.all(
    Array.from({ length: 10 }, () => deliver(body, eventId))
  );

  assert.deepEqual(new Set(codes), new Set([200]));
  assert.equal(await statusOf(payment.id), "SUCCESS");

  const events = await prisma.webhookEvent.findMany({
    where: { paymentId: payment.id },
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].deliveries, 10);
});

test("a webhook with a wrong signature changes nothing", async () => {
  const payment = await createRazorpayPayment();
  const body = webhookBody(payment.providerOrderId);

  assert.equal(await deliver(body, newEvent(), sign(body + " ")), 401);
  assert.equal(await deliver(body, newEvent(), "short"), 401);
  assert.equal(await statusOf(payment.id), "PENDING");
});

test("a webhook with a wrong amount does not mark the payment paid", async () => {
  const payment = await createRazorpayPayment();
  const body = webhookBody(payment.providerOrderId, "captured", 100);

  assert.equal(await deliver(body, newEvent()), 200);
  assert.equal(await statusOf(payment.id), "PENDING");
});

test("a failed attempt can be followed by a successful one, in any order", async () => {
  const payment = await createRazorpayPayment();
  const failed = webhookBody(payment.providerOrderId, "failed");
  const captured = webhookBody(payment.providerOrderId, "captured");

  await deliver(failed, newEvent());
  assert.equal(await statusOf(payment.id), "PENDING");

  await deliver(captured, newEvent());
  assert.equal(await statusOf(payment.id), "SUCCESS");

  await deliver(failed, newEvent()); // arrives late
  assert.equal(await statusOf(payment.id), "SUCCESS");
});

test("an event for an unknown order is accepted, so Razorpay stops resending", async () => {
  assert.equal(await deliver(webhookBody("order_unknown"), newEvent()), 200);
});
