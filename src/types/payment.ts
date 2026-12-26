export type PaymentStatus = "PENDING" | "SUCCESS" | "FAILED";
export type PaymentProvider = "SIMULATED" | "RAZORPAY";

export interface CreatePaymentInput {
  userId: string;
  amount: number;
  currency: string;
  idempotencyKey: string;
  provider: PaymentProvider;
}

export interface Payment {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  provider: PaymentProvider;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
