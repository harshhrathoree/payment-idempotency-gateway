import { useState, type ReactNode } from "react";
import {
  listPayments,
  newIdempotencyKey,
  sendPayment,
  type Attempt,
  type Payment,
  type Provider,
} from "./api";

// A new customer on every page load, so old test data never mixes in.
export const USER_ID = `demo-${newIdempotencyKey().slice(0, 8)}`;

export const rupees = (paise: number) =>
  (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });

// Sends payments and remembers what happened. Each panel gets its own copy.
export function usePayments(amount: number, provider: Provider = "simulated") {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendOne(key: string) {
    const attempt = await sendPayment(USER_ID, amount, key, provider);
    setAttempts((previous) => [...previous, attempt]);
    return attempt;
  }

  async function send(
    keys: string[],
    mode: "together" | "one by one"
  ): Promise<Attempt[]> {
    setBusy(true);
    setError(null);

    let sent: Attempt[] = [];

    try {
      if (mode === "together") {
        sent = await Promise.all(keys.map(sendOne));
      } else {
        for (const key of keys) {
          sent.push(await sendOne(key));
        }
      }

      // Count what the database really has, not what the replies claimed.
      setPayments(await listPayments(USER_ID));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }

    return sent;
  }

  function reset() {
    setAttempts([]);
    setPayments([]);
    setError(null);
  }

  // The list has all of this user's payments. Keep the ones this panel made.
  const keys = new Set(attempts.map((attempt) => attempt.idempotencyKey));
  const ownPayments = payments.filter((p) => keys.has(p.idempotencyKey));

  return { attempts, payments: ownPayments, busy, error, send, reset };
}

export function Summary({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="summary">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AttemptsTable({ attempts }: { attempts: Attempt[] }) {
  if (attempts.length === 0) {
    return null;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Key</th>
            <th>Status</th>
            <th>Payment</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {attempts.map((attempt, index) => (
            <tr key={index}>
              <td>{index + 1}</td>
              <td>
                <code>{attempt.idempotencyKey.slice(0, 8)}</code>
              </td>
              <td>{attempt.httpStatus || "No reply"}</td>
              <td>
                {attempt.payment ? (
                  <code>{attempt.payment.id.slice(0, 8)}</code>
                ) : (
                  attempt.error
                )}
              </td>
              <td>{attempt.durationMs} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
