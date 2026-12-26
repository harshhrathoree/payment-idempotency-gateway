import { useState } from "react";
import {
  listPayments,
  newIdempotencyKey,
  sendPayment,
  type Attempt,
  type Payment,
} from "./api";

// A new customer on every page load, so old test data never mixes in.
const USER_ID = `demo-${newIdempotencyKey().slice(0, 8)}`;

const rupees = (paise: number) =>
  (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });

// Sends payments and remembers what happened. Each panel gets its own copy.
function usePayments(amount: number) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendOne(key: string) {
    const attempt = await sendPayment(USER_ID, amount, key);
    setAttempts((previous) => [...previous, attempt]);
  }

  async function send(keys: string[], mode: "together" | "one by one") {
    setBusy(true);
    setError(null);

    try {
      if (mode === "together") {
        await Promise.all(keys.map(sendOne));
      } else {
        for (const key of keys) {
          await sendOne(key);
        }
      }

      // Count what the database really has, not what the replies claimed.
      setPayments(await listPayments(USER_ID));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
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

function Results({
  attempts,
  payments,
}: {
  attempts: Attempt[];
  payments: Payment[];
}) {
  const charged = payments
    .filter((payment) => payment.status === "SUCCESS")
    .reduce((total, payment) => total + payment.amount, 0);

  return (
    <>
      <dl className="summary">
        <div>
          <dt>Requests sent</dt>
          <dd>{attempts.length}</dd>
        </div>
        <div>
          <dt>Payments in database</dt>
          <dd>{payments.length}</dd>
        </div>
        <div>
          <dt>Total charged</dt>
          <dd>{rupees(charged)}</dd>
        </div>
      </dl>

      {attempts.length > 0 && (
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
                    {attempt.paymentId ? (
                      <code>{attempt.paymentId.slice(0, 8)}</code>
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
      )}
    </>
  );
}

export function App() {
  const [amountInRupees, setAmountInRupees] = useState("500");
  const [sharedKey, setSharedKey] = useState(newIdempotencyKey);

  const amount = Math.round(Number(amountInRupees) * 100);
  const validAmount = Number.isSafeInteger(amount) && amount > 0;

  const problem = usePayments(amount);
  const solution = usePayments(amount);

  // Browsers open only about 6 connections to one server, so if both panels
  // sent together, one would wait in line and its results would mislead.
  const locked = problem.busy || solution.busy;

  function startNewPayment() {
    setSharedKey(newIdempotencyKey());
    solution.reset();
  }

  return (
    <main>
      <h1>Charged once, however many times you retry</h1>
      <p>
        A customer wants to make <strong>one</strong> payment, but the network
        is bad and the app keeps sending it again.
      </p>

      <label htmlFor="amount">Amount in rupees</label>
      <input
        id="amount"
        type="number"
        min="1"
        value={amountInRupees}
        onChange={(event) => setAmountInRupees(event.target.value)}
      />

      <section className="problem">
        <h2>The problem</h2>
        <p>
          Every request gets a new key, so the server cannot tell that they are
          retries. This is what happens without idempotency.
        </p>
        <button
          disabled={locked || !validAmount}
          onClick={() =>
            problem.send(
              Array.from({ length: 5 }, newIdempotencyKey),
              "together"
            )
          }
        >
          {problem.busy ? "Sending…" : "Send 5 times, new key each time"}
        </button>
        {problem.error && <p role="alert">{problem.error}</p>}
        <Results attempts={problem.attempts} payments={problem.payments} />
      </section>

      <section className="solution">
        <h2>The solution</h2>
        <p>
          Every request carries the same key:{" "}
          <code>{sharedKey.slice(0, 8)}</code>
        </p>
        <button
          disabled={locked || !validAmount}
          onClick={() =>
            solution.send(Array(5).fill(sharedKey), "one by one")
          }
        >
          {solution.busy ? "Sending…" : "Send 5 times, one by one"}
        </button>
        <button
          disabled={locked || !validAmount}
          onClick={() => solution.send(Array(10).fill(sharedKey), "together")}
        >
          {solution.busy ? "Sending…" : "Send 10 at once"}
        </button>
        <button disabled={locked} onClick={startNewPayment}>
          Start a new payment
        </button>
        {solution.error && <p role="alert">{solution.error}</p>}
        <Results attempts={solution.attempts} payments={solution.payments} />
      </section>
    </main>
  );
}
