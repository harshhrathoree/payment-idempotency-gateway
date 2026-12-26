import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { paymentSuccessTotal } from "../config/metrics.js";
import { prisma } from "../config/prisma.js";
import {
  findPaymentByOrderId,
  markPaid,
} from "../repositories/payment.repository.js";

export interface RazorpayEvent {
  event: string; // for example "payment.captured"
  payload?: {
    payment?: {
      entity?: {
        id: string;
        order_id: string | null;
        amount: number;
        currency: string;
        status: string;
      };
    };
  };
}

// Only Razorpay and this server know the secret, so only they can make
// a matching signature for these exact bytes.
export function isValidSignature(rawBody: Buffer, signature: string): boolean {
  if (!env.razorpayWebhookSecret) {
    return false;
  }

  const expected = createHmac("sha256", env.razorpayWebhookSecret)
    .update(rawBody)
    .digest("hex");

  const a = Buffer.from(expected);
  const b = Buffer.from(signature);

  // A normal === can leak, through timing, how many characters matched.
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleRazorpayEvent(
  eventId: string,
  event: RazorpayEvent
): Promise<void> {
  const paid = event.payload?.payment?.entity;
  const payment = paid?.order_id
    ? await findPaymentByOrderId(paid.order_id)
    : null;

  // Both changes are saved together, or neither is.
  const changed = await prisma.$transaction(async (tx) => {
    await tx.webhookEvent.upsert({
      where: { id: eventId },
      create: { id: eventId, type: event.event, paymentId: payment?.id },
      update: { deliveries: { increment: 1 } },
    });

    // "payment.failed" is only recorded: the customer may still try again
    // on the same order and succeed.
    if (!payment || paid?.status !== "captured") {
      return false;
    }

    if (paid.amount !== payment.amount || paid.currency !== payment.currency) {
      logger.error(
        { eventId, paymentId: payment.id },
        "Webhook amount does not match the payment"
      );
      return false;
    }

    return markPaid(payment.id, paid.id, tx);
  });

  if (changed) {
    paymentSuccessTotal.inc();
  }

  logger.info(
    { eventId, type: event.event, paymentId: payment?.id, changed },
    "Webhook handled"
  );
}

export async function countWebhooks(paymentId: string) {
  const { _count, _sum } = await prisma.webhookEvent.aggregate({
    where: { paymentId },
    _count: true,
    _sum: { deliveries: true },
  });

  return { events: _count, deliveries: _sum.deliveries ?? 0 };
}
