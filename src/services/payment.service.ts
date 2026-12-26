import { randomUUID } from "node:crypto";

import {
  CreatePaymentInput,
  Payment,
} from "../types/payment.js";

import {
  createPayment,
  findPaymentByIdempotencyKey,
  updatePaymentStatus,
} from "../repositories/payment.repository.js";

import { chargePayment } from "./payment-processor.service.js";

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
