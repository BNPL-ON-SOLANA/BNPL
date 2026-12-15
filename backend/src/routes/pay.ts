import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import { advisoryCreditCheck } from "../services/credit-check.js";
import { MerchantService } from "../services/merchant-service.js";
import { buildAuthorizePurchase, deriveMerchantTokenAccount } from "../chain/builders.js";
import type { ChainReader } from "../chain/reader.js";
import { MockChainReader } from "../chain/reader.js";
import type { PurchaseStore } from "../services/purchase-store.js";
import type { BackendOptions } from "../config/options.js";
import { SqlitePurchaseStore } from "../services/purchase-store.js";
import { PROGRAM_ID } from "../chain/contract.js";

const bodySchema = z.object({ account: z.string().min(1) }).strict();
const querySchema = z.object({
  amount: z.coerce.number().int().finite().positive().max(1_000_000_000),
  reference: z.string().min(1),
});


function parsePublicKey(value: string, field: string): PublicKey {
  try {
    return new PublicKey(value);
  } catch {
    throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`);
  }
}

export function createPayRouter(options: BackendOptions = {}) {
  const merchantService = new MerchantService(options.merchantWallet, options.iconUrl);
  const chainReader = options.chainReader ?? new MockChainReader();
  const store = options.store ?? new SqlitePurchaseStore(":memory:", options.pendingOrderTtlSeconds ?? 900, options.pendingOrderGraceSeconds ?? 3600);
  const settlementMint = options.settlementMint ?? new PublicKey("11111111111111111111111111111111");
  const clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
  const chainMode = options.chainMode ?? "mock";
  const programId = options.programId ?? new PublicKey(PROGRAM_ID);
  const connection = options.connection;
  const payRouter = Router();
  function getMerchant(merchantId: string) {
    const merchant = merchantService.findById(merchantId);
    if (!merchant?.registered) {
      throw new ApiError(404, "MERCHANT_NOT_REGISTERED", "Merchant is not registered");
    }
    return merchant;
  }

payRouter.get("/pay/:merchantId", (request, response, next) => {
  try {
    const merchant = getMerchant(request.params.merchantId);
    response.json({ label: merchant.label, icon: merchant.icon });
  } catch (error) {
    next(error);
  }
});

payRouter.post("/pay/:merchantId", async (request, response, next) => {
  try {
    const now = clock();
    store.deleteExpiredPendingOrders(now);
    const merchant = getMerchant(request.params.merchantId);
    const parsedBody = bodySchema.safeParse(request.body);
    const parsedQuery = querySchema.safeParse(request.query);
    if (!parsedBody.success || !parsedQuery.success) {
      throw new ApiError(400, "INVALID_REQUEST", "account in the body and amount and reference in the query are required");
    }

    const customer = parsePublicKey(parsedBody.data.account, "account");
    const reference = parsePublicKey(parsedQuery.data.reference, "reference");
    if (reference.equals(customer)) throw new ApiError(400, "INVALID_REFERENCE", "reference must differ from account");
    const merchantAccount = await chainReader.getMerchantAccount(merchant.wallet);
    if (!merchantAccount?.active) throw new ApiError(422, "MERCHANT_NOT_REGISTERED", "Merchant is not registered or active");
    const decision = await advisoryCreditCheck(chainReader, customer, merchant.wallet, BigInt(parsedQuery.data.amount));
    if (!decision.allowed) {
      throw new ApiError(422, decision.reason, `Advisory credit check refused: ${decision.reason}`);
    }
    // The real check reads merchant.settlement_account from chain once the IDL exists.
    if (chainMode === "real") {
      const merchantTokenAccount = deriveMerchantTokenAccount(merchant.wallet, settlementMint);
      if (!(await connection?.getAccountInfo(merchantTokenAccount))) throw new ApiError(422, "MERCHANT_TOKEN_ACCOUNT_MISSING", "Merchant associated token account does not exist");
    }
    const recentBlockhash = chainMode === "real" ? (await connection?.getLatestBlockhash())?.blockhash : new PublicKey("SysvarRecentB1ockHashes11111111111111111111").toBase58();
    if (!recentBlockhash) throw new ApiError(502, "RPC_ERROR", "Unable to fetch a recent blockhash");
    const built = buildAuthorizePurchase({ customer, merchant: merchant.wallet, settlementMint, amount: BigInt(parsedQuery.data.amount), recentBlockhash, reference, programId });
    const purchaseId = Buffer.from(built.purchaseId!).toString("hex");
    const createdAt = now;
    store.savePendingOrder({ reference: reference.toBase58(), purchaseId, amount: String(parsedQuery.data.amount), merchant: merchant.wallet.toBase58(), customer: customer.toBase58(), createdAt });

    response.json({
      transaction: built.transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
      message: "Review and sign this purchase in your wallet",
      order: { reference: reference.toBase58(), purchaseId, amount: parsedQuery.data.amount, merchant: merchant.id, customer: customer.toBase58(), createdAt },
    });
  } catch (error) {
    next(error);
  }
});
  return payRouter;
}
