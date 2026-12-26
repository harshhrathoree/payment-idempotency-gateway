import { useEffect, useState } from "react";
import {
  getConfig,
  newIdempotencyKey,
  syncPayment,
  type Payment,
  type Proof,
} from "./api";
import { AttemptsTable, rupees, Summary, usePayments } from "./shared";

declare global {
  interface Window {
    Razorpay?: new (options: object) => { open(): void };
  }
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load Razorpay Checkout"));
    document.head.append(script);
  });
}

// Opens Razorpay's payment window and waits until it is closed.
function openCheckout(
  keyId: string,
  payment: Omit<Payment, "idempotencyKey">
): Promise<void> {
  return new Promise((resolve) => {
    new window.Razorpay!({
      key: keyId,
      order_id: payment.providerOrderId,
      amount: payment.amount,
      currency: payment.currency,
      name: "Idempotency demo",
      // Both only mean "the window closed". Our server asks Razorpay
      // whether money was really taken.
      handler: () => resolve(),
      modal: { ondismiss: () => resolve() },
    }).open();
  });
}

export function RazorpayDemo({
  amount,
  disabled,
  onBusyChange,
}: {
  amount: number;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const [keyId, setKeyId] = useState<string | null>(null);
  const [sharedKey, setSharedKey] = useState(newIdempotencyKey);
  const [proof, setProof] = useState<Proof | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const razorpay = usePayments(amount, "razorpay");

  useEffect(() => {
    getConfig()
      .then((config) => setKeyId(config.razorpayKeyId))
      .catch(() => setMessage("The API is not running."));
  }, []);

  const paymentId =
    razorpay.attempts.find((attempt) => attempt.payment)?.payment?.id ?? null;

  // Runs one action at a time and shows any error it throws.
  async function run(action: () => Promise<void>) {
    onBusyChange(true);
    setMessage(null);
    setAlreadyPaid(false);

    try {
      await action();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      onBusyChange(false);
    }
  }

  async function check(id: string) {
    setProof(await syncPayment(id));
  }

  async function pay() {
    const [attempt] = await razorpay.send([sharedKey], "one by one");
    const payment = attempt?.payment;

    if (!payment) {
      throw new Error(attempt?.error ?? "The payment could not be started.");
    }

    if (payment.status === "SUCCESS") {
      setAlreadyPaid(true);
    } else if (payment.providerOrderId && keyId) {
      await loadCheckout();
      await openCheckout(keyId, payment);
    } else {
      throw new Error("Razorpay did not create an order. Start a new payment.");
    }

    await check(payment.id);
  }

  async function retry(count: number, mode: "together" | "one by one") {
    const attempts = await razorpay.send(Array(count).fill(sharedKey), mode);
    const id = paymentId ?? attempts.find((a) => a.payment)?.payment?.id;

    if (id) {
      await check(id);
    }
  }

  function startNewPayment() {
    setSharedKey(newIdempotencyKey());
    setProof(null);
    setMessage(null);
    setAlreadyPaid(false);
    razorpay.reset();
  }

  return (
    <section className="razorpay">
      <h2>The proof, with Razorpay</h2>
      <p>
        A real order in Razorpay Test Mode. No real money moves. In Checkout,
        choose Netbanking, pick any bank and press Success. Then keep retrying.
        Key:{" "}
        <code>{sharedKey.slice(0, 8)}</code>
      </p>

      {keyId === null ? (
        <p>
          Add <code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code>{" "}
          to <code>.env</code>, then restart the API and reload this page.
        </p>
      ) : (
        <>
          <button disabled={disabled} onClick={() => run(pay)}>
            Pay with Razorpay
          </button>
          <button
            disabled={disabled}
            onClick={() => run(() => retry(5, "one by one"))}
          >
            Retry 5 times
          </button>
          <button
            disabled={disabled}
            onClick={() => run(() => retry(10, "together"))}
          >
            Retry 10 at once
          </button>
          <button
            disabled={disabled || !paymentId}
            onClick={() => run(() => check(paymentId!))}
          >
            Check with Razorpay
          </button>
          <button disabled={disabled} onClick={startNewPayment}>
            Start a new payment
          </button>
        </>
      )}

      {(message ?? razorpay.error) && (
        <p role="alert">{message ?? razorpay.error}</p>
      )}

      {alreadyPaid && (
        <p role="status">Already paid, so Checkout did not open again.</p>
      )}

      <Summary
        items={[
          ["Requests sent", razorpay.attempts.length],
          ["Payments in database", razorpay.payments.length],
          ["Status", proof?.payment.status ?? (paymentId ? "PENDING" : "Not started")],
          ["Captured at Razorpay", proof?.capturedCount ?? 0],
          ["Total charged", rupees(proof?.capturedTotal ?? 0)],
        ]}
      />
      {proof && proof.webhook.events > 0 && (
        <p>
          Razorpay webhooks delivered{" "}
          <strong>{proof.webhook.deliveries}</strong> times for{" "}
          <strong>{proof.webhook.events}</strong> event(s). Repeats changed
          nothing.
        </p>
      )}
      <AttemptsTable attempts={razorpay.attempts} />
    </section>
  );
}
