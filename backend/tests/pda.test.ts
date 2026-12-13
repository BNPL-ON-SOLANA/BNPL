import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accountDiscriminator, decodeCustomerCreditAccount, decodeMerchantAccount, decodePoolConfig, decodePurchaseRecord, findAssociatedTokenAddress, findCreditPda, findMerchantPda, findPoolPda, findPurchasePda, findVaultAta, instructionDiscriminator } from "../src/chain/pda.js";

const customer = new PublicKey("11111111111111111111111111111111");
const merchant = new PublicKey("BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ");
const mint = customer;
const purchaseId = Uint8Array.from({ length: 16 }, (_, index) => index);
const disc = (name: string) => Buffer.from(accountDiscriminator(name));
const pubkey = (key: PublicKey) => key.toBuffer();
const u64 = (value: bigint) => { const buffer = Buffer.alloc(8); buffer.writeBigUInt64LE(value); return buffer; };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("PR 3 PDAs and decoders", () => {
  it("derives stable PDAs and the pool vault ATA", () => {
    expect(findPoolPda()).toEqual(findPoolPda());
    expect(findCreditPda(customer)).toEqual(findCreditPda(customer));
    expect(findMerchantPda(merchant)).toEqual(findMerchantPda(merchant));
    expect(findPurchasePda(customer, purchaseId)).toEqual(findPurchasePda(customer, purchaseId));
    expect(findVaultAta(mint)).toEqual(findAssociatedTokenAddress(findPoolPda(), mint));
  });

  it("computes eight byte Anchor discriminators", () => {
    expect(instructionDiscriminator("authorize_purchase")).toEqual(Buffer.from("416f31326eee6a8f", "hex"));
    expect(accountDiscriminator("PoolConfig")).toEqual(Buffer.from("1a6c0e7b74e6812b", "hex"));
    expect(instructionDiscriminator("authorize_purchase")).toHaveLength(8);
    expect(accountDiscriminator("PoolConfig")).toHaveLength(8);
    expect(instructionDiscriminator("authorize_purchase")).toEqual(createHash("sha256").update("global:authorize_purchase").digest().subarray(0, 8));
  });

  it("decodes pool, credit, and merchant fixtures", () => {
    const pool = decodePoolConfig(Buffer.concat([disc("PoolConfig"), pubkey(customer), pubkey(merchant), pubkey(mint), Buffer.from(u64(3600n)), u64(5n), Buffer.from([7])]));
    expect(pool.repayment_period_seconds).toBe(3600n);
    expect(pool.minimum_liquidity_reserve).toBe(5n);
    const credit = decodeCustomerCreditAccount(Buffer.concat([disc("CustomerCreditAccount"), pubkey(customer), u64(100n), u64(20n), Buffer.from([2, 0, 0, 0]), Buffer.from([3])]));
    expect(credit.overdue_count).toBe(2);
    const decodedMerchant = decodeMerchantAccount(Buffer.concat([disc("MerchantAccount"), pubkey(merchant), Buffer.from([1, 4])]));
    expect(decodedMerchant.active).toBe(true);
    expect(decodedMerchant.bump).toBe(4);
  });

  it("falls back to the old customer credit layout", () => {
    const oldData = Buffer.concat([disc("CustomerCreditAccount"), pubkey(customer), u64(100n), u64(20n), Buffer.from([3])]);
    expect(oldData).toHaveLength(57);
    const credit = decodeCustomerCreditAccount(oldData);
    expect(credit.credit_limit).toBe(100n);
    expect(credit.used_credit).toBe(20n);
    expect(credit.overdue_count).toBe(0);
    expect(credit.bump).toBe(3);
  });

  it("logs the selected customer credit layout only when DEBUG_DECODE is set", () => {
    const newData = Buffer.concat([disc("CustomerCreditAccount"), pubkey(customer), u64(100n), u64(20n), Buffer.from([2, 0, 0, 0, 3])]);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubEnv("DEBUG_DECODE", "");
    decodeCustomerCreditAccount(newData);
    expect(info).not.toHaveBeenCalled();
    vi.stubEnv("DEBUG_DECODE", "1");
    decodeCustomerCreditAccount(newData);
    expect(info).toHaveBeenCalledWith("CustomerCreditAccount decoded with the new layout");
  });

  it.each([[0, "Outstanding"], [1, "Repaid"], [2, "Overdue"]] as const)("decodes PurchaseStatus %s", (tag, status) => {
    const data = Buffer.concat([disc("PurchaseRecord"), pubkey(customer), pubkey(merchant), Buffer.from(purchaseId), u64(100n), u64(50n), u64(50n), Buffer.alloc(8), Buffer.from([tag, 9])]);
    expect(decodePurchaseRecord(data).status).toBe(status);
  });

  it("rejects an account with the wrong discriminator", () => {
    expect(() => decodePoolConfig(Buffer.alloc(64))).toThrow("Invalid account discriminator for PoolConfig");
  });
});
