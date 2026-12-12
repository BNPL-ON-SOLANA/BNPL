import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { MockChainReader } from "../src/chain/reader.js";
import { advisoryCreditCheck } from "../src/services/credit-check.js";

const wallet = new PublicKey("11111111111111111111111111111111");

describe("advisory credit check", () => {
  it("refuses purchases over the credit limit", async () => {
    const result = await advisoryCreditCheck(new MockChainReader(), wallet, wallet, 1_001n);
    expect(result).toEqual({ allowed: false, reason: "OVER_LIMIT" });
  });

  it("refuses purchases when the vault is low", async () => {
    const result = await advisoryCreditCheck(new MockChainReader(undefined, 10n), wallet, wallet, 11n);
    expect(result).toEqual({ allowed: false, reason: "VAULT_LOW" });
  });

  it("allows a purchase that draws the vault below the liquidity reserve", async () => {
    const reader = new MockChainReader(undefined, 10n, 100n);
    const pool = await reader.getPoolConfig();
    expect(10n).toBeLessThan(pool.minimum_liquidity_reserve);
    const result = await advisoryCreditCheck(reader, wallet, wallet, 10n);
    expect(result).toEqual({ allowed: true, reason: null });
  });

  it("refuses customers with overdue purchases", async () => {
    const result = await advisoryCreditCheck(new MockChainReader({ owner: wallet.toBase58(), credit_limit: 1_000n, used_credit: 0n, overdue_count: 1, bump: 0 }), wallet, wallet, 1n);
    expect(result).toEqual({ allowed: false, reason: "CUSTOMER_OVERDUE" });
  });
});
