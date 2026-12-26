import express, { type ErrorRequestHandler } from "express";
import paymentRoutes from "./routes/payment.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import webhookRoutes from "./routes/webhook.routes.js";
import { rateLimit } from "./middleware/rate-limit.middleware.js";
import {pinoHttp} from "pino-http";
import { randomUUID } from "node:crypto";
import { logger } from "./config/logger.js";
import { register } from "./config/metrics.js";
const app = express();

// Before express.json(): the signature covers the raw bytes of the body.
app.use("/webhooks", webhookRoutes);

app.use(express.json());

app.use(
  pinoHttp({
    logger,

    genReqId: () => randomUUID(),

    customProps: (req) => ({
      userId: req.body?.userId,
      idempotencyKey: req.headers["idempotency-key"],
    }),
  })
);

app.get("/metrics", async (_req, res) => {
  res.setHeader("Content-Type", register.contentType);
  res.end(await register.metrics());
});

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
  });
});

app.use("/api/v1", dashboardRoutes);

app.use(rateLimit);
app.get("/api/v1/load-test", (req, res) => {
  res.status(200).json({
    status: "ok",
  });
});

app.use("/api/v1", paymentRoutes);

// Express knows this is an error handler because it has four parameters.
// It must come after every route.
const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  // The reply has already started, so let Express close the connection.
  if (res.headersSent) {
    return next(err);
  }

  const status = err.status ?? 500;

  if (status >= 500) {
    logger.error({ err }, "Unhandled error");
  }

  // Client mistakes get the reason. Our own failures stay private.
  res.status(status).json({
    error: status < 500 ? err.message : "Internal server error",
  });
};

app.use(handleError);

export default app;
