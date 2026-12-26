import { useState } from "react";
import { newIdempotencyKey, type Attempt, type Payment } from "./api";
import { RazorpayDemo } from "./RazorpayDemo";
import { AttemptsTable, rupees, Summary, usePayments } from "./shared";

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
      <Summary
        items={[
          ["Requests sent", attempts.length],
          ["Payments in database", payments.length],
          ["Total charged", rupees(charged)],
        ]}
      />
      <AttemptsTable attempts={attempts} />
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
  const [razorpayBusy, setRazorpayBusy] = useState(false);
  const locked = problem.busy || solution.busy || razorpayBusy;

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

      <RazorpayDemo
        amount={amount}
        disabled={locked || !validAmount}
        onBusyChange={setRazorpayBusy}
      />
    </main>
  );
}
