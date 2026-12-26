import { Router } from "express";
import { listPayments } from "../repositories/payment.repository.js";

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

export default router;
