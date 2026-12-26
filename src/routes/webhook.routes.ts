import express, { Router } from "express";
import { logger } from "../config/logger.js";
import {
  handleRazorpayEvent,
  isValidSignature,
} from "../services/webhook.service.js";

const router = Router();

// express.raw() keeps the body as bytes. Parsing and rebuilding the JSON
// could change spacing, and then the signature would no longer match.
router.post(
  "/razorpay",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const signature = req.header("X-Razorpay-Signature");
    const eventId = req.header("X-Razorpay-Event-Id");

    if (
      !signature ||
      !Buffer.isBuffer(req.body) ||
      !isValidSignature(req.body, signature)
    ) {
      logger.warn("Webhook rejected: invalid signature");
      return res.status(401).json({ error: "Invalid signature" });
    }

    if (!eventId) {
      return res.status(400).json({ error: "Event ID header is required" });
    }

    await handleRazorpayEvent(eventId, JSON.parse(req.body.toString("utf8")));

    // Any 2xx tells Razorpay to stop resending, even for events we ignore.
    return res.json({ received: true });
  }
);

export default router;
