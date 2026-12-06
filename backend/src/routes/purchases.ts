import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import type { PurchaseStore } from "../services/purchase-store.js";

const confirmSchema = z.object({
  signature: z.string().min(1),
  customer: z.string().min(1),
  merchant: z.string().min(1),
  purchaseId: z.string().regex(/^[0-9a-f]{32}$/i),
  amount: z.coerce.number().int().positive().max(1_000_000_000),
  dueAt: z.coerce.number().int().positive().optional(),
});

function wallet(value: string, field: string) {
  try { return new PublicKey(value).toBase58(); } catch { throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`); }
}

export function createPurchaseRouter(store: PurchaseStore) {
  const router = Router();
  router.post("/purchases/confirm", (request, response, next) => {
    try {
      const parsed = confirmSchema.safeParse(request.body);
      if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", "signature, customer, merchant, purchaseId, and amount are required");
      const customer = wallet(parsed.data.customer, "customer");
      const merchant = wallet(parsed.data.merchant, "merchant");
      if (request.app.locals.chainMode !== "real" && parsed.data.signature.length < 32) throw new ApiError(400, "INVALID_SIGNATURE", "Signature is not valid");
      if (store.hasPurchase(parsed.data.purchaseId)) throw new ApiError(409, "DUPLICATE_PURCHASE_ID", "Purchase ID was already confirmed");
      const amount = parsed.data.amount.toString();
      store.savePurchase({ purchaseId: parsed.data.purchaseId, signature: parsed.data.signature, customer, merchant, originalAmount: amount, outstandingDebt: amount, amountRepaid: "0", dueAt: String(parsed.data.dueAt ?? Date.now() + 30 * 24 * 60 * 60 * 1000), status: "Outstanding" });
      response.status(201).json({ status: "confirmed", purchaseId: parsed.data.purchaseId });
    } catch (error) { next(error); }
  });
  router.get("/customers/:wallet/credit", (request, response, next) => {
    try { const customer = wallet(request.params.wallet, "wallet"); response.json(store.getCredit(customer)); } catch (error) { next(error); }
  });
  router.get("/customers/:wallet/purchases", (request, response, next) => {
    try { const customer = wallet(request.params.wallet, "wallet"); response.json({ purchases: store.listPurchases(customer) }); } catch (error) { next(error); }
  });
  return router;
}
