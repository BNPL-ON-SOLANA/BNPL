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
});
