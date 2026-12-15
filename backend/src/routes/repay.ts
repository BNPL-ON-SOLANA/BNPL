import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import { buildRepayPurchase } from "../chain/builders.js";
import { PROGRAM_ID } from "../chain/contract.js";
import { MockChainReader } from "../chain/reader.js";
import type { BackendOptions } from "../config/options.js";

const bodySchema = z.object({ account: z.string().min(1) }).strict();
const querySchema = z.object({ amount: z.string().regex(/^\d+$/) });

function publicKey(value: string, field: string) {
  try {
    return new PublicKey(value);
  } catch {
    throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`);
  }
}

export function createRepayRouter(options: BackendOptions = {}) {
  const chainMode = options.chainMode ?? "mock";
  const reader = options.chainReader ?? new MockChainReader();
  const connection = options.connection;
  const programId = options.programId ?? new PublicKey(PROGRAM_ID);
  const settlementMint = options.settlementMint ?? new PublicKey("11111111111111111111111111111111");
  const icon = options.iconUrl ?? "https://example.com/icon.png";
  const router = Router();

  router.get("/repay/:purchaseId", (request, response) => {
    response.json({ label: "Repay BNPL purchase", icon });
  });

  router.post("/repay/:purchaseId", async (request, response, next) => {
    try {
      if (chainMode !== "real") {
        throw new ApiError(501, "REPAY_REAL_MODE_ONLY", "Repayment requests require real chain mode");
      }

      const purchaseIdHex = request.params.purchaseId;
      if (!/^[0-9a-fA-F]{32}$/.test(purchaseIdHex)) {
        throw new ApiError(400, "INVALID_PURCHASE_ID", "purchaseId must be 16 bytes encoded as hexadecimal");
      }
      const body = bodySchema.safeParse(request.body);
      const query = querySchema.safeParse(request.query);
      if (!body.success || !query.success) {
        throw new ApiError(400, "INVALID_REQUEST", "account in the body and a positive amount query are required");
      }

      const customer = publicKey(body.data.account, "account");
      const amount = BigInt(query.data.amount);
      if (amount <= BigInt(0)) {
        throw new ApiError(400, "INVALID_REQUEST", "amount must be positive");
      }
      const purchaseId = Buffer.from(purchaseIdHex, "hex");
      const purchase = await reader.findPurchaseRecord(customer, purchaseId);
      if (!purchase || purchase.customer !== customer.toBase58()) {
        throw new ApiError(404, "PURCHASE_NOT_FOUND", "Purchase record does not exist for this customer");
      }
      if (purchase.status === "Repaid") {
        throw new ApiError(422, "PURCHASE_NOT_OUTSTANDING", "Purchase has no outstanding debt");
      }
      if (amount > purchase.outstanding_debt) {
        throw new ApiError(422, "REPAY_EXCEEDS_DEBT", "Repayment amount exceeds the outstanding debt");
      }

      const recentBlockhash = (await connection?.getLatestBlockhash())?.blockhash;
      if (!recentBlockhash) {
        throw new ApiError(502, "RPC_ERROR", "Unable to fetch a recent blockhash");
      }
      const built = buildRepayPurchase({
        customer,
        settlementMint,
        amount,
        purchaseId,
        recentBlockhash,
        programId,
      });
      response.json({
        transaction: built.transaction.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        }).toString("base64"),
        message: "Review and sign this repayment in your wallet",
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
