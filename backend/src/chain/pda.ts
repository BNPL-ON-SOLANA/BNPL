import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID, type CustomerCreditAccount, type MerchantAccount, type PoolConfig, type PurchaseRecord, type PurchaseStatus } from "./contract.js";

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const BPF_LOADER_UPGRADEABLE_ID = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

function programKey(programId = new PublicKey(PROGRAM_ID)) { return programId; }
function seed(value: string) { return Buffer.from(value, "utf8"); }

export function findPoolPda(programId?: PublicKey) { return PublicKey.findProgramAddressSync([seed("pool")], programKey(programId))[0]; }
export function findCreditPda(customer: PublicKey, programId?: PublicKey) { return PublicKey.findProgramAddressSync([seed("credit"), customer.toBuffer()], programKey(programId))[0]; }
export function findMerchantPda(merchant: PublicKey, programId?: PublicKey) { return PublicKey.findProgramAddressSync([seed("merchant"), merchant.toBuffer()], programKey(programId))[0]; }
export function findPurchasePda(customer: PublicKey, purchaseId: Uint8Array, programId?: PublicKey) {
  if (purchaseId.length !== 16) throw new Error("purchase_id must contain 16 bytes");
  return PublicKey.findProgramAddressSync([seed("purchase"), customer.toBuffer(), Buffer.from(purchaseId)], programKey(programId))[0];
}
export function findVaultAta(settlementMint: PublicKey, programId?: PublicKey) {
  const pool = findPoolPda(programId);
  return PublicKey.findProgramAddressSync([pool.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), settlementMint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];
}
export function findProgramDataAddress(programId?: PublicKey) {
  return PublicKey.findProgramAddressSync([programKey(programId).toBuffer()], BPF_LOADER_UPGRADEABLE_ID)[0];
}
export function findAssociatedTokenAddress(owner: PublicKey, mint: PublicKey) {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];
}

export function instructionDiscriminator(name: string) { return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8); }
export function accountDiscriminator(name: string) { return createHash("sha256").update(`account:${name}`).digest().subarray(0, 8); }

class Reader {
  private offset = 0;
  constructor(private readonly data: Buffer) {}
  bytes(length: number) { if (this.offset + length > this.data.length) throw new Error("Account data is truncated"); const value = this.data.subarray(this.offset, this.offset + length); this.offset += length; return value; }
  pubkey() { return new PublicKey(this.bytes(32)).toBase58(); }
  u8() { return this.bytes(1).readUInt8(0); }
  u32() { return this.bytes(4).readUInt32LE(0); }
  u64() { return this.bytes(8).readBigUInt64LE(0); }
  i64() { return this.bytes(8).readBigInt64LE(0); }
}

function checked(data: Buffer, name: string) {
  const reader = new Reader(data);
  if (!reader.bytes(8).equals(accountDiscriminator(name))) throw new Error(`Invalid account discriminator for ${name}`);
  return reader;
}

export function decodePoolConfig(data: Buffer): PoolConfig {
  const reader = checked(data, "PoolConfig");
  return { admin: reader.pubkey(), settlement_mint: reader.pubkey(), vault_token_account: reader.pubkey(), repayment_period_seconds: reader.i64(), minimum_liquidity_reserve: reader.u64(), bump: reader.u8() };
}

export function decodeCustomerCreditAccount(data: Buffer): CustomerCreditAccount {
  if (data.length >= 61) {
    try {
      const reader = checked(data, "CustomerCreditAccount");
      const account = { owner: reader.pubkey(), credit_limit: reader.u64(), used_credit: reader.u64(), overdue_count: reader.u32(), bump: reader.u8() };
      if (process.env.DEBUG_DECODE) console.info("CustomerCreditAccount decoded with the new layout");
      return account;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("Account data is truncated")) throw error;
    }
  }
  if (data.length >= 57) {
    const reader = checked(data, "CustomerCreditAccount");
    const account = { owner: reader.pubkey(), credit_limit: reader.u64(), used_credit: reader.u64(), overdue_count: 0, bump: reader.u8() };
    if (process.env.DEBUG_DECODE) console.info("CustomerCreditAccount decoded with the old layout");
    return account;
  }
  throw new Error("CustomerCreditAccount data is too short");
}

export function decodeMerchantAccount(data: Buffer): MerchantAccount {
  const reader = checked(data, "MerchantAccount");
  return { owner: reader.pubkey(), active: reader.u8() !== 0, bump: reader.u8() };
}

export function decodePurchaseRecord(data: Buffer): PurchaseRecord {
  const reader = checked(data, "PurchaseRecord");
  const customer = reader.pubkey();
  const merchant = reader.pubkey();
  const purchaseId = new Uint8Array(reader.bytes(16));
  const originalAmount = reader.u64();
  const outstandingDebt = reader.u64();
  const amountRepaid = reader.u64();
  const dueAt = reader.i64();
  const statusTag = reader.u8();
  const statuses: PurchaseStatus[] = ["Outstanding", "Repaid", "Overdue"];
  const status = statuses[statusTag];
  if (!status) throw new Error(`Invalid PurchaseStatus tag ${statusTag}`);
  return { customer, merchant, purchase_id: purchaseId, original_amount: originalAmount, outstanding_debt: outstandingDebt, amount_repaid: amountRepaid, due_at: dueAt, status, bump: reader.u8() };
}
