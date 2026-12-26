import { prisma } from "../config/prisma.js";
import {
  Prisma,
  type Payment as PaymentRow,
} from "../../generated/prisma/client.js";
import {
  CreatePaymentInput,
  Payment,
  PaymentStatus,
} from "../types/payment.js";

// Prisma's code for "a unique rule was broken".
const UNIQUE_VIOLATION = "P2002";

function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    userId: row.userId,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// Returns null if this user already has a payment with this idempotency key.
export async function createPayment(
  input: CreatePaymentInput & {
    id: string;
    status: PaymentStatus;
  }
): Promise<Payment | null> {
  try {
    const row = await prisma.payment.create({
      data: {
        id: input.id,
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
        amount: BigInt(input.amount),
        currency: input.currency,
        status: input.status,
      },
    });

    return toPayment(row);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === UNIQUE_VIOLATION
    ) {
      return null;
    }

    throw error;
  }
}

export async function findPaymentByIdempotencyKey(
  userId: string,
  idempotencyKey: string
): Promise<Payment | null> {
  const row = await prisma.payment.findUnique({
    where: {
      userId_idempotencyKey: {
        userId,
        idempotencyKey,
      },
    },
  });

  return row ? toPayment(row) : null;
}

const MAX_LISTED_PAYMENTS = 50;

// For the dashboard: this user's newest payments, with the key that made each.
export async function listPayments(
  userId: string
): Promise<Array<Payment & { idempotencyKey: string }>> {
  const rows = await prisma.payment.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: MAX_LISTED_PAYMENTS,
  });

  return rows.map((row) => ({
    ...toPayment(row),
    idempotencyKey: row.idempotencyKey,
  }));
}

export async function updatePaymentStatus(
  paymentId: string,
  status: PaymentStatus
): Promise<Payment> {
  const row = await prisma.payment.update({
    where: {
      id: paymentId,
    },
    data: {
      status,
    },
  });

  return toPayment(row);
}
