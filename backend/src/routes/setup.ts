import { PublicKey } from "@solana/web3.js";
import { Router } from "express";
import { z } from "zod";
import { ApiError } from "../errors/api-error.js";
import { buildCreateCustomerCredit } from "../chain/builders.js";
import { PROGRAM_ID } from "../chain/contract.js";
import { MockChainReader } from "../chain/reader.js";
import type { BackendOptions } from "../config/options.js";

const bodySchema = z.object({ account: z.string().min(1) }).strict();
const MOCK_BLOCKHASH = new PublicKey("SysvarRecentB1ockHashes11111111111111111111").toBase58();

function parseAccount(value: string) {
  try { return new PublicKey(value); } catch { throw new ApiError(400, "INVALID_PUBLIC_KEY", "account is not a valid Solana public key"); }
}

export function createSetupRouter(options: BackendOptions = {}) {
  const chainReader = options.chainReader ?? new MockChainReader();
  const chainMode = options.chainMode ?? "mock";
  const programId = options.programId ?? new PublicKey(PROGRAM_ID);
  const connection = options.connection;
  const router = Router();
  router.get("/setup/credit-account", (_request, response) => response.json({ label: "Create BNPL credit account", icon: "https://example.com/icon.png" }));
  router.post("/setup/credit-account", async (request, response, next) => {
    try {
      const parsed = bodySchema.safeParse(request.body);
      if (!parsed.success) throw new ApiError(400, "INVALID_REQUEST", "account is required");
      const account = parseAccount(parsed.data.account);
      if (await chainReader.getCreditAccount(account)) throw new ApiError(409, "CREDIT_ACCOUNT_EXISTS", "Customer credit account already exists");
      const recentBlockhash = chainMode === "real" ? (await connection?.getLatestBlockhash())?.blockhash : MOCK_BLOCKHASH;
      if (!recentBlockhash) throw new ApiError(502, "RPC_ERROR", "Unable to fetch a recent blockhash");
      const built = buildCreateCustomerCredit(account, recentBlockhash, programId);
      response.json({ transaction: built.transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), message: "Review and sign this credit account setup in your wallet" });
    } catch (error) { next(error); }
  });
  return router;
}
