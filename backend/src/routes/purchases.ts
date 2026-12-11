import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import type { PurchaseStore } from "../services/purchase-store.js";
import type { ChainReader } from "../chain/reader.js";
import { MockChainReader } from "../chain/reader.js";
import type { BackendOptions, ChainMode } from "../config/options.js";
import { SqlitePurchaseStore } from "../services/purchase-store.js";

const confirmSchema = z.object({
  signature: z.string().min(1),
  reference: z.string().min(1).optional(),
});

function wallet(value: string, field: string) {
  try { return new PublicKey(value).toBase58(); } catch { throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`); }
}

export function createPurchaseRouter(options: BackendOptions = {}) {
  const store = options.store ?? new SqlitePurchaseStore(":memory:", options.pendingOrderTtlSeconds ?? 900, options.pendingOrderGraceSeconds ?? 3600);
  const reader = options.chainReader ?? new MockChainReader();
  const chainMode: ChainMode = options.chainMode ?? "mock";
  const clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
  const router = Router();
  router.post("/purchases/confirm", async (request, response, next) => {
    try {
      const parsed = confirmSchema.safeParse(request.body);
      if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", "signature and optional reference are required");
      if (chainMode === "real" && !parsed.data.reference) throw new ApiError(400, "REFERENCE_REQUIRED", "reference is required in real mode");
      const now = clock();
      const reference = parsed.data.reference ? wallet(parsed.data.reference, "reference") : null;
      if (reference) {
        const liveOrder = store.getPendingOrder(reference, now);
        if (!liveOrder) {
          if (store.isPendingOrderExpired(reference, now)) throw new ApiError(410, "ORDER_EXPIRED", "Pending order has expired");
          throw new ApiError(404, "ORDER_NOT_FOUND", "No pending order exists for this reference");
        }
      }
      const candidates = reference ? [store.getPendingOrder(reference, now)].filter((order): order is NonNullable<typeof order> => order !== null) : store.listPendingOrders(now);
      if (candidates.length === 0) throw new ApiError(404, "ORDER_NOT_FOUND", "No live pending orders exist");
      const resolvedReference = await reader.findPendingOrderReference(parsed.data.signature, candidates);
      const order = resolvedReference ? store.getPendingOrder(resolvedReference, now) : null;
      if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "No pending order exists for this reference");
      if (store.hasPurchase(order.purchaseId)) throw new ApiError(409, "DUPLICATE_PURCHASE_ID", "Purchase ID was already confirmed");
      if (store.hasSignature(parsed.data.signature)) throw new ApiError(409, "DUPLICATE_SIGNATURE", "This transaction signature was already used");
      const purchase = await reader.confirmPurchase(parsed.data.signature, order);
      store.savePurchaseAndDeletePending(purchase, order.reference);
      response.status(201).json({ status: "confirmed", purchaseId: purchase.purchaseId });
    } catch (error) { next(error); }
  });
  router.get("/customers/:wallet/credit", async (request, response, next) => {
    try {
      const customer = wallet(request.params.wallet, "wallet");
      const account = await reader.getCreditAccount(new PublicKey(customer));
      if (!account) throw new ApiError(404, "NO_ACCOUNT", "Customer credit account does not exist");
      response.json({ creditLimit: account.credit_limit.toString(), usedCredit: account.used_credit.toString() });
    } catch (error) { next(error); }
  });
  router.get("/customers/:wallet/purchases", (request, response, next) => {
    try { const customer = wallet(request.params.wallet, "wallet"); response.json({ purchases: store.listPurchases(customer) }); } catch (error) { next(error); }
  });
  return router;
}
