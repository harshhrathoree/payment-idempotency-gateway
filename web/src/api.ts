export interface Payment {
  id: string;
  userId: string;
  amount: number; // in paise
  currency: string;
  status: "PENDING" | "SUCCESS" | "FAILED";
  createdAt: string;
  idempotencyKey: string;
}

// What happened when we sent one request.
export interface Attempt {
  idempotencyKey: string;
  httpStatus: number; // 0 means no reply arrived
  paymentId: string | null;
  error: string | null;
  durationMs: number;
}

// One key per payment the customer wants to make, not one per request.
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export async function sendPayment(
  userId: string,
  amount: number,
  idempotencyKey: string
): Promise<Attempt> {
  const startedAt = performance.now();

  let httpStatus = 0;
  let paymentId: string | null = null;
  let error: string | null = null;

  try {
    const response = await fetch("/api/v1/payments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ userId, amount, currency: "INR" }),
    });

    httpStatus = response.status;

    const body = await response.json();
    paymentId = body.payment?.id ?? null;
    error = body.error ?? null;
  } catch {
    // We cannot know if the server did the work. Retry with the SAME key.
    error = "No usable reply from the server";
  }

  return {
    idempotencyKey,
    httpStatus,
    paymentId,
    error,
    durationMs: Math.round(performance.now() - startedAt),
  };
}

export async function listPayments(userId: string): Promise<Payment[]> {
  const response = await fetch(
    `/api/v1/payments?userId=${encodeURIComponent(userId)}`
  );

  // fetch does not throw for 4xx or 5xx, so check it ourselves.
  if (!response.ok) {
    throw new Error(`Could not load payments (HTTP ${response.status})`);
  }

  const body = await response.json();

  return body.payments;
}
