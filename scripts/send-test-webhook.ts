// Acts as Razorpay: signs a "payment.captured" event and sends it twice,
// then sends a changed copy with the old signature.
//
// Usage: npx tsx scripts/send-test-webhook.ts [order_id]
// Without an order ID, it uses the newest unpaid Razorpay payment.
import { createHmac, randomUUID } from "node:crypto";
import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.js";

async function send(body: string, signature: string, eventId: string) {
  const response = await fetch(
    `http://localhost:${env.port}/webhooks/razorpay`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": signature,
        "X-Razorpay-Event-Id": eventId,
      },
      body,
    }
  );

  return `${response.status} ${await response.text()}`;
}

async function main() {
  const orderId = process.argv[2];

  const payment = await prisma.payment.findFirst({
    where: orderId
      ? { providerOrderId: orderId }
      : { provider: "RAZORPAY", status: "PENDING", providerOrderId: { not: null } },
    orderBy: { createdAt: "desc" },
  });

  if (!payment) {
    console.log("No matching Razorpay payment. Start one in the dashboard first.");
    return;
  }

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: `pay_fake_${randomUUID().slice(0, 8)}`,
          order_id: payment.providerOrderId,
          amount: Number(payment.amount),
          currency: payment.currency,
          status: "captured",
        },
      },
    },
  });

  const signature = createHmac("sha256", env.razorpayWebhookSecret)
    .update(body)
    .digest("hex");

  const eventId = `evt_fake_${randomUUID().slice(0, 8)}`;

  console.log("Payment:          ", payment.id, payment.status);
  console.log("First delivery:   ", await send(body, signature, eventId));
  console.log("Same event again: ", await send(body, signature, eventId));
  console.log(
    "Changed body:     ",
    await send(body.replace("captured", "tampered"), signature, eventId)
  );

  const after = await prisma.payment.findUnique({
    where: { id: payment.id },
    include: { webhookEvents: true },
  });

  console.log("Payment now:      ", after?.status, after?.providerPaymentId);
  console.log("Events stored:    ", after?.webhookEvents.length);
  console.log("Deliveries:       ", after?.webhookEvents[0]?.deliveries);
}

main().finally(() => prisma.$disconnect());
