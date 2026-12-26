export interface Payment {
  id: string;
  userId: string;
  amount: number; // in paise
  currency: string;
  status: "PENDING" | "SUCCESS" | "FAILED";
  providerOrderId: string | null;
  createdAt: string;
  idempotencyKey: string;
}

export type Provider = "simulated" | "razorpay";

// What happened when we sent one request.
export interface Attempt {
  idempotencyKey: string;
  httpStatus: number; // 0 means no reply arrived
  payment: Omit<Payment, "idempotencyKey"> | null;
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
  idempotencyKey: string,
  provider: Provider = "simulated"
): Promise<Attempt> {
  const startedAt = performance.now();

  let httpStatus = 0;
  let payment: Attempt["payment"] = null;
  let error: string | null = null;

  try {
    const response = await fetch("/api/v1/payments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ userId, amount, currency: "INR", provider }),
    });

    httpStatus = response.status;

    const body = await response.json();
    payment = body.payment ?? null;
    error = body.error ?? null;
  } catch {
    // We cannot know if the server did the work. Retry with the SAME key.
    error = "No usable reply from the server";
  }

  return {
    idempotencyKey,
    httpStatus,
    payment,
    error,
    durationMs: Math.round(performance.now() - startedAt),
  };
}

async function request<T>(path: string, method = "GET"): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { method });

  // fetch does not throw for 4xx or 5xx, so check it ourselves.
  if (!response.ok) {
    throw new Error(`The server replied HTTP ${response.status}`);
  }

  return response.json();
}

export async function listPayments(userId: string): Promise<Payment[]> {
  const { payments } = await request<{ payments: Payment[] }>(
    `/payments?userId=${encodeURIComponent(userId)}`
  );

  return payments;
}

export function getConfig() {
  return request<{ razorpayKeyId: string | null }>("/config");
}

// What Razorpay itself says about this payment.
export interface Proof {
  payment: Omit<Payment, "idempotencyKey">;
  capturedCount: number;
  capturedTotal: number;
  webhook: { events: number; deliveries: number };
}

export function syncPayment(paymentId: string) {
  return request<Proof>(`/payments/${paymentId}/sync`, "POST");
}
