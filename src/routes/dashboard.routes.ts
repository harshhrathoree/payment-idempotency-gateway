import { Router } from "express";
import { env } from "../config/env.js";
import { listPayments } from "../repositories/payment.repository.js";
import { syncPayment } from "../services/payment.service.js";

const router = Router();

// Read-only data for the dashboard.
router.get("/payments", async (req, res) => {
  const { userId } = req.query;

  // "?userId=a&userId=b" arrives as an array, so check the type too.
  if (typeof userId !== "string" || !userId) {
    return res.status(400).json({
      error: "userId query parameter is required",
    });
  }

  return res.json({ payments: await listPayments(userId) });
});

// The key ID is public: Checkout needs it in the browser. Never send the secret.
router.get("/config", (_req, res) => {
  res.json({ razorpayKeyId: env.razorpayKeyId || null });
});

router.post("/payments/:id/sync", async (req, res) => {
  const result = await syncPayment(req.params.id);

  if (!result) {
    return res.status(404).json({ error: "Payment not found" });
  }

  return res.json(result);
});

export default router;
