import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import { MockChainReader } from "../chain/reader.js";
import { advisoryCreditCheck } from "../services/credit-check.js";
import { MerchantService } from "../services/merchant-service.js";

const requestSchema = z.object({
  account: z.string().min(1),
  amount: z.coerce.number().finite().positive().max(1_000_000_000),
  reference: z.string().min(1),
});

const merchantService = new MerchantService();
const chainReader = new MockChainReader();
const mockRecentBlockhash = new PublicKey("SysvarRecentB1ockHashes11111111111111111111").toBase58();

function parsePublicKey(value: string, field: string): PublicKey {
  try {
    return new PublicKey(value);
  } catch {
    throw new ApiError(400, "INVALID_PUBLIC_KEY", `${field} is not a valid Solana public key`);
  }
}

function getMerchant(merchantId: string) {
  const merchant = merchantService.findById(merchantId);
  if (!merchant?.registered) {
    throw new ApiError(404, "MERCHANT_NOT_REGISTERED", "Merchant is not registered");
  }
  return merchant;
}

export const payRouter = Router();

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
    const merchant = getMerchant(request.params.merchantId);
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_REQUEST", "account, positive amount, and reference are required");
    }

    const customer = parsePublicKey(parsed.data.account, "account");
    const reference = parsePublicKey(parsed.data.reference, "reference");
    const decision = await advisoryCreditCheck(chainReader, customer, merchant.wallet, BigInt(parsed.data.amount));
    if (!decision.allowed) {
      throw new ApiError(422, decision.reason, `Advisory credit check refused: ${decision.reason}`);
    }
    const transaction = new Transaction({
      feePayer: customer,
      recentBlockhash: mockRecentBlockhash,
    }).add(
      new TransactionInstruction({
        programId: SystemProgram.programId,
        keys: [
          { pubkey: customer, isSigner: true, isWritable: true },
          { pubkey: merchant.wallet, isSigner: false, isWritable: true },
          { pubkey: reference, isSigner: false, isWritable: false },
        ],
        data: Buffer.from(`bnpl:${merchant.id}:${parsed.data.amount}`),
      }),
    );

    response.json({
      transaction: transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
      message: "Review and sign this purchase in your wallet",
    });
  } catch (error) {
    next(error);
  }
});
