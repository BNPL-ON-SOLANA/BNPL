import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import type { PurchaseStore } from "../services/purchase-store.js";
import type { ChainReader } from "../chain/reader.js";
import { MockChainReader } from "../chain/reader.js";
import type { BackendOptions, ChainMode } from "../config/options.js";
import { SqlitePurchaseStore } from "../services/purchase-store.js";
import { confirmOrder } from "../services/confirm-order.js";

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
      if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", "signature and reference are required");
      if (!parsed.data.reference) throw new ApiError(400, "REFERENCE_REQUIRED", "reference is required to identify the pending order");
      const now = clock();
      const reference = wallet(parsed.data.reference, "reference");
      const result = await confirmOrder(reference, parsed.data.signature, {
        store,
        reader,
        chainMode,
        now,
      });
      response.status(201).json(result);
    } catch (error) { next(error); }
  });
  router.get("/orders/:reference", (request, response, next) => {
    try {
      const reference = wallet(request.params.reference, "reference");
      const order = store.getOrderStatus(reference, clock());
      if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "No order exists for this reference");
      response.json(order);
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
  router.get("/customers/:wallet/purchases", async (request, response, next) => {
    try {
      const customer = wallet(request.params.wallet, "wallet");
      if (chainMode === "mock") {
        response.json({ purchases: store.listPurchases(customer) });
        return;
      }

      const signatures = new Map(
        store.listPurchases(customer).map((purchase) => [purchase.purchaseId, purchase.signature]),
      );
      const records = await reader.listPurchaseRecords(new PublicKey(customer));
      response.json({
        purchases: records.map((record) => {
          const purchaseId = Buffer.from(record.purchase_id).toString("hex");
          return {
            purchaseId,
            signature: signatures.get(purchaseId) ?? null,
            customer: record.customer,
            merchant: record.merchant,
            originalAmount: record.original_amount.toString(),
            outstandingDebt: record.outstanding_debt.toString(),
            amountRepaid: record.amount_repaid.toString(),
            dueAt: record.due_at.toString(),
            status: record.status,
          };
        }),
      });
    } catch (error) { next(error); }
  });
  return router;
}
