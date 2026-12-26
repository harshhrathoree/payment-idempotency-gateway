import { env } from "../config/env.js";

const API_URL = "https://api.razorpay.com/v1";

// Shorter than the 10 second idempotency lock, so we give up
// before another request can take the lock.
const TIMEOUT_MS = 8000;

export interface RazorpayPayment {
  id: string;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
}

export function isRazorpayConfigured(): boolean {
  return Boolean(env.razorpayKeyId && env.razorpayKeySecret);
}

async function callRazorpay<T>(path: string, body?: object): Promise<T> {
  const credentials = Buffer.from(
    `${env.razorpayKeyId}:${env.razorpayKeySecret}`
  ).toString("base64");

  const response = await fetch(`${API_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      `Razorpay replied ${response.status}: ${data.error?.description ?? "unknown error"}`
    );
  }

  return data as T;
}

// An order says what should be paid. Nobody is charged until the customer
// completes Checkout. Our payment ID is the receipt, linking the two systems.
export async function createOrder(input: {
  amount: number;
  currency: string;
  receipt: string;
}): Promise<{ id: string }> {
  return callRazorpay("/orders", input);
}

// Every attempt to pay this order, including failed ones.
export async function listOrderPayments(
  orderId: string
): Promise<RazorpayPayment[]> {
  const { items } = await callRazorpay<{ items: RazorpayPayment[] }>(
    `/orders/${encodeURIComponent(orderId)}/payments`
  );

  return items;
}
