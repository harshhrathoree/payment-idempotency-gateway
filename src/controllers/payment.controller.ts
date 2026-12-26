import { Request, Response } from "express";
import { processPayment } from "../services/payment.service.js";
import { isRazorpayConfigured } from "../services/razorpay.service.js";
import { PaymentProvider } from "../types/payment.js";
import { findPaymentByIdempotencyKey } from "../repositories/payment.repository.js";
import {
  createFingerprint,
  getCachedResponse,
  saveCachedResponse,
  acquireLock,
  releaseLock,
} from "../services/idempotency.service.js";
import {
  paymentRequestsTotal,
  paymentSuccessTotal,
  paymentFailedTotal,
  paymentTimeoutTotal,
  idempotencyCacheHitTotal,
  idempotencyCacheMissTotal,
  idempotencyConflictTotal,
  paymentProcessingDuration,
} from "../config/metrics.js";

const SUPPORTED_CURRENCIES = ["INR"];

const RAZORPAY_MINIMUM_AMOUNT = 100; // 1 rupee

const PROVIDERS = new Map<unknown, PaymentProvider>([
  [undefined, "SIMULATED"],
  ["simulated", "SIMULATED"],
  ["razorpay", "RAZORPAY"],
]);

const KEY_REUSED_ERROR =
  "Idempotency-Key was already used with a different amount, currency or provider";

export async function createPayment(
  req: Request,
  res: Response
) {
    paymentRequestsTotal.inc();
  const idempotencyKey = req.header("Idempotency-Key");

  req.log.info("Payment request received");

  if (!idempotencyKey) {
    req.log.warn("Missing Idempotency-Key");

    return res.status(400).json({
      error: "Idempotency-Key header is required",
    });
  }

  const { userId, amount, currency } = req.body ?? {};

  if (!userId || amount === undefined || !currency) {
    req.log.warn("Invalid payment request");

    return res.status(400).json({
      error: "userId, amount and currency are required",
    });
  }

  if (typeof userId !== "string") {
    req.log.warn("Invalid userId");

    return res.status(400).json({
      error: "userId must be a string",
    });
  }

  // Above Number.MAX_SAFE_INTEGER, JavaScript silently rounds whole numbers.
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    req.log.warn({ amount }, "Invalid payment amount");

    return res.status(400).json({
      error:
        "amount must be a positive integer in the smallest currency unit",
    });
  }

  if (!SUPPORTED_CURRENCIES.includes(currency)) {
    req.log.warn({ currency }, "Unsupported currency");

    return res.status(400).json({
      error: `Unsupported currency: ${currency}`,
    });
  }

  const provider = PROVIDERS.get(req.body.provider);

  if (!provider) {
    return res.status(400).json({
      error: "provider must be simulated or razorpay",
    });
  }

  if (provider === "RAZORPAY") {
    if (!isRazorpayConfigured()) {
      return res.status(503).json({
        error: "Razorpay keys are missing. Add them to .env",
      });
    }

    if (amount < RAZORPAY_MINIMUM_AMOUNT) {
      return res.status(400).json({
        error: "Razorpay needs at least 100 paise",
      });
    }
  }

  const fingerprint = createFingerprint(provider, amount, currency);

  const cachedResponse = await getCachedResponse(userId, idempotencyKey);

  if (cachedResponse && cachedResponse.fingerprint !== fingerprint) {
    req.log.warn("Idempotency-Key reused with a different request");

    return res.status(422).json({
      error: KEY_REUSED_ERROR,
    });
  }

  if (cachedResponse) {
     idempotencyCacheHitTotal.inc();

    req.log.info(
      "Idempotency cache hit"
    );

    return res
      .status(cachedResponse.statusCode)
      .json(cachedResponse.body);
  }

  req.log.info(
    "Idempotency cache miss"
  );
  idempotencyCacheMissTotal.inc();

  const lockToken = await acquireLock(userId, idempotencyKey);

  if (!lockToken) {
    req.log.warn(
      { idempotencyKey },
      "Payment already processing"
    );
      idempotencyConflictTotal.inc();

    return res.status(409).json({
      error:
        "Payment with this Idempotency-Key is already being processed",
    });
  }

  req.log.info(
    "Idempotency lock acquired"
  );

  try {
    // Redis may have lost the reply, so ask the source of truth before charging.
    let payment = await findPaymentByIdempotencyKey(userId, idempotencyKey);

    if (payment) {
      req.log.info(
        { paymentId: payment.id, status: payment.status },
        "Existing payment found in database"
      );
    } else {
      req.log.info({ amount, currency }, "Processing payment");

      const endTimer = paymentProcessingDuration.startTimer();
      const result = await processPayment({
        userId,
        amount,
        currency,
        idempotencyKey,
        provider,
      });

      payment = result.payment;

      if (result.created) {
        endTimer();

        if (payment.status === "SUCCESS") paymentSuccessTotal.inc();
        if (payment.status === "FAILED") paymentFailedTotal.inc();
        // A new Razorpay payment is PENDING because the customer has not paid
        // yet. Only a simulated one is PENDING because of a timeout.
        if (payment.status === "PENDING" && provider === "SIMULATED") {
          paymentTimeoutTotal.inc();
        }
      }

      req.log.info(
        {
          paymentId: payment.id,
          status: payment.status,
          created: result.created,
        },
        "Payment processed"
      );
    }

    const actual = createFingerprint(
      payment.provider,
      payment.amount,
      payment.currency
    );

    if (actual !== fingerprint) {
      req.log.warn("Idempotency-Key reused with a different request");

      return res.status(422).json({
        error: KEY_REUSED_ERROR,
      });
    }

    const statusCode = payment.status === "PENDING" ? 202 : 201;
    const responseBody = { payment };

    // PENDING is expected to change, so never cache it.
    if (payment.status !== "PENDING") {
      await saveCachedResponse(userId, idempotencyKey, {
        statusCode,
        body: responseBody,
        fingerprint,
      });

      req.log.info(
        { paymentId: payment.id, status: payment.status, statusCode },
        "Payment response cached"
      );
    }

    return res.status(statusCode).json(responseBody);
  } catch (error) {
    req.log.error(
      {
        err: error,
        idempotencyKey,
      },
      "Payment processing failed"
    );

    throw error;
  } finally {
    await releaseLock(userId, idempotencyKey, lockToken);

    req.log.info(
      "Idempotency lock released"
    );
  }
}