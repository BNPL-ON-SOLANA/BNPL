import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { MockChainReader } from "../src/chain/reader.js";
import { advisoryCreditCheck } from "../src/services/credit-check.js";

const wallet = new PublicKey("11111111111111111111111111111111");

describe("security boundaries", () => {
  it("refuses without a credit account", async () => {
    expect(await advisoryCreditCheck(new MockChainReader(null), wallet, wallet, 1n)).toEqual({ allowed: false, reason: "NO_ACCOUNT" });
  });

  it("refuses an invalid amount before chain access", async () => {
    expect(await advisoryCreditCheck(new MockChainReader(), wallet, wallet, 0n)).toEqual({ allowed: false, reason: "INVALID_AMOUNT" });
  });
});
