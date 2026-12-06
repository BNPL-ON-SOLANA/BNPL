import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import type { PurchaseStore } from "../services/purchase-store.js";
import type { ChainReader } from "../chain/reader.js";

const confirmSchema = z.object({
  signature: z.string().min(1),
  reference: z.string().min(1).optional(),
});

function wallet(value: string, field: string) {
  try { return new PublicKey(value).toBase58(); } catch { throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`); }
}

export function createPurchaseRouter(store: PurchaseStore, reader: ChainReader) {
  const router = Router();
  router.post("/purchases/confirm", async (request, response, next) => {
    try {
      const parsed = confirmSchema.safeParse(request.body);
      if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", "signature and optional reference are required");
      const order = parsed.data.reference ? store.getPendingOrder(wallet(parsed.data.reference, "reference")) : null;
      if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "No pending order exists for this reference");
      if (store.hasPurchase(order.purchaseId)) throw new ApiError(409, "DUPLICATE_PURCHASE_ID", "Purchase ID was already confirmed");
      const purchase = await reader.confirmPurchase(parsed.data.signature, order);
      store.savePurchase(purchase);
      response.status(201).json({ status: "confirmed", purchaseId: purchase.purchaseId });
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
