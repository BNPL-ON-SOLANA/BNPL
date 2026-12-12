import { PublicKey } from "@solana/web3.js";
import type { ChainReader } from "../chain/reader.js";

export type CreditReason = "NO_ACCOUNT" | "OVER_LIMIT" | "VAULT_LOW" | "MERCHANT_NOT_REGISTERED" | "INVALID_AMOUNT" | "CUSTOMER_OVERDUE";
export type CreditDecision = { allowed: true; reason: null } | { allowed: false; reason: CreditReason };

export async function advisoryCreditCheck(reader: ChainReader, customer: PublicKey, merchant: PublicKey | null, amount: bigint): Promise<CreditDecision> {
  if (amount <= 0n) return { allowed: false, reason: "INVALID_AMOUNT" };
  if (!merchant) return { allowed: false, reason: "MERCHANT_NOT_REGISTERED" };
  const account = await reader.getCreditAccount(customer);
  if (!account) return { allowed: false, reason: "NO_ACCOUNT" };
  if (account.overdue_count > 0) return { allowed: false, reason: "CUSTOMER_OVERDUE" };
  const nextUsed = account.used_credit + amount;
  if (nextUsed < account.used_credit || nextUsed > account.credit_limit) return { allowed: false, reason: "OVER_LIMIT" };
  // Purchases may draw the vault below the reserve. The reserve limits withdrawals, not purchases.
  if (await reader.getVaultBalance() < amount) return { allowed: false, reason: "VAULT_LOW" };
  return { allowed: true, reason: null };
}
