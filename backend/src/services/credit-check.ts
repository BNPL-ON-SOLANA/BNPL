import { PublicKey } from "@solana/web3.js";
import type { ChainReader } from "../chain/reader.js";

export type CreditReason = "NO_ACCOUNT" | "OVER_LIMIT" | "VAULT_LOW" | "MERCHANT_NOT_REGISTERED" | "INVALID_AMOUNT";
export type CreditDecision = { allowed: true; reason: null } | { allowed: false; reason: CreditReason };

export async function advisoryCreditCheck(reader: ChainReader, customer: PublicKey, merchant: PublicKey | null, amount: bigint): Promise<CreditDecision> {
  if (amount <= 0n) return { allowed: false, reason: "INVALID_AMOUNT" };
  if (!merchant) return { allowed: false, reason: "MERCHANT_NOT_REGISTERED" };
  const account = await reader.getCreditAccount(customer);
  if (!account) return { allowed: false, reason: "NO_ACCOUNT" };
  const nextUsed = account.used_credit + amount;
  if (nextUsed < account.used_credit || nextUsed > account.credit_limit) return { allowed: false, reason: "OVER_LIMIT" };
  const pool = await reader.getPoolConfig();
  if (BigInt(pool.vault) < amount) return { allowed: false, reason: "VAULT_LOW" };
  return { allowed: true, reason: null };
}
