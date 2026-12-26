import { randomUUID } from "node:crypto";

import {
  CreatePaymentInput,
  Payment,
} from "../types/payment.js";

import {
  createPayment,
  findPaymentById,
  findPaymentByIdempotencyKey,
  markPaid,
  saveProviderOrder,
  updatePaymentStatus,
} from "../repositories/payment.repository.js";

import { logger } from "../config/logger.js";
import { paymentSuccessTotal } from "../config/metrics.js";
import { chargePayment } from "./payment-processor.service.js";
import { createOrder, listOrderPayments } from "./razorpay.service.js";
import { countWebhooks } from "./webhook.service.js";

interface ProcessPaymentResult {
  payment: Payment;
  created: boolean; // false: another request had already created it
}

export async function processPayment(
  input: CreatePaymentInput
): Promise<ProcessPaymentResult> {
  const paymentId = randomUUID();

  const pendingPayment = await createPayment({
    ...input,
    id: paymentId,
    status: "PENDING",
  });

  // Another request inserted this payment first. Never charge again.
  if (!pendingPayment) {
    const existing = await findPaymentByIdempotencyKey(
      input.userId,
      input.idempotencyKey
    );

    if (!existing) {
      throw new Error("Payment already exists but could not be loaded");
    }

    return { payment: existing, created: false };
  }

  if (input.provider === "RAZORPAY") {
    return {
      payment: await startRazorpayPayment(pendingPayment),
      created: true,
    };
  }

  const processorResult = await chargePayment();

  if (processorResult === "SUCCESS") {
    return {
      payment: await updatePaymentStatus(paymentId, "SUCCESS"),
      created: true,
    };
  }

  if (processorResult === "FAILED") {
    return {
      payment: await updatePaymentStatus(paymentId, "FAILED"),
      created: true,
    };
  }

  return { payment: pendingPayment, created: true };
}

// Creates the order. The payment stays PENDING until the customer pays.
async function startRazorpayPayment(payment: Payment): Promise<Payment> {
  try {
    const order = await createOrder({
      amount: payment.amount,
      currency: payment.currency,
      receipt: payment.id,
    });

    return await saveProviderOrder(payment.id, order.id);
  } catch (error) {
    // Safe to call this FAILED, even after a timeout: nobody received
    // the order ID, so nobody can pay that order.
    logger.error({ err: error, paymentId: payment.id }, "Razorpay order failed");

    return updatePaymentStatus(payment.id, "FAILED");
  }
}

export interface SyncResult {
  payment: Payment;
  capturedCount: number;
  capturedTotal: number;
  webhook: { events: number; deliveries: number };
}

// Asks Razorpay what really happened. We never trust the browser for this.
export async function syncPayment(
  paymentId: string
): Promise<SyncResult | null> {
  const payment = await findPaymentById(paymentId);

  if (!payment) {
    return null;
  }

  const webhook = await countWebhooks(paymentId);

  if (!payment.providerOrderId) {
    return { payment, capturedCount: 0, capturedTotal: 0, webhook };
  }

  const attempts = await listOrderPayments(payment.providerOrderId);
  const captured = attempts.filter((attempt) => attempt.status === "captured");

  const match = captured.find(
    (attempt) =>
      attempt.amount === payment.amount && attempt.currency === payment.currency
  );

  if (match && (await markPaid(payment.id, match.id))) {
    paymentSuccessTotal.inc();
  }

  return {
    payment: (await findPaymentById(paymentId)) ?? payment,
    capturedCount: captured.length,
    capturedTotal: captured.reduce((sum, attempt) => sum + attempt.amount, 0),
    webhook,
  };
}
