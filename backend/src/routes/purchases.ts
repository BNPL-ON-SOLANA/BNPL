import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import type { PurchaseStore } from "../services/purchase-store.js";
import type { ChainReader } from "../chain/reader.js";
import type { ChainMode } from "../server.js";

const confirmSchema = z.object({
  signature: z.string().min(1),
  reference: z.string().min(1).optional(),
});

function wallet(value: string, field: string) {
  try { return new PublicKey(value).toBase58(); } catch { throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`); }
}

export function createPurchaseRouter(store: PurchaseStore, reader: ChainReader, chainMode: ChainMode = "mock") {
  const router = Router();
  router.post("/purchases/confirm", async (request, response, next) => {
    try {
      const parsed = confirmSchema.safeParse(request.body);
      if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", "signature and optional reference are required");
      if (chainMode === "real" && !parsed.data.reference) throw new ApiError(400, "REFERENCE_REQUIRED", "reference is required in real mode");
      const candidates = parsed.data.reference ? [store.getPendingOrder(wallet(parsed.data.reference, "reference"))].filter((order): order is NonNullable<typeof order> => order !== null) : store.listPendingOrders();
      const resolvedReference = await reader.findPendingOrderReference(parsed.data.signature, candidates);
      const order = resolvedReference ? store.getPendingOrder(resolvedReference) : null;
      if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "No pending order exists for this reference");
      if (store.hasPurchase(order.purchaseId)) throw new ApiError(409, "DUPLICATE_PURCHASE_ID", "Purchase ID was already confirmed");
      const purchase = await reader.confirmPurchase(parsed.data.signature, order);
      store.savePurchase(purchase);
      response.status(201).json({ status: "confirmed", purchaseId: purchase.purchaseId });
    } catch (error) { next(error); }
  });
  router.get("/customers/:wallet/credit", (request, response, next) => {
    void (async () => {
      try {
        const customer = wallet(request.params.wallet, "wallet");
        const account = await reader.getCreditAccount(new PublicKey(customer));
        if (!account) throw new ApiError(404, "NO_ACCOUNT", "Customer credit account does not exist");
        response.json({ creditLimit: account.credit_limit.toString(), usedCredit: account.used_credit.toString() });
      } catch (error) { next(error); }
    })();
  });
  router.get("/customers/:wallet/purchases", (request, response, next) => {
    try { const customer = wallet(request.params.wallet, "wallet"); response.json({ purchases: store.listPurchases(customer) }); } catch (error) { next(error); }
  });
  return router;
}
