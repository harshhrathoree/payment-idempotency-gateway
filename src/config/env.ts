import "dotenv/config";

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || "",
  redisUrl: process.env.REDIS_URL || "",

  processorResult:
    (process.env.PAYMENT_PROCESSOR_RESULT as
      | "SUCCESS"
      | "FAILED"
      | "TIMEOUT") || "SUCCESS",

  processingDelayMs:
    Number(process.env.PAYMENT_PROCESSING_DELAY_MS) || 3000,

  // Optional. Without them, only simulated payments work.
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || "",
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || "",
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || "",
};
