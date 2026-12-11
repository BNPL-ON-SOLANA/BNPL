import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { buildAuthorizePurchase, buildCreateCustomerCredit, buildRepayPurchase, deriveMerchantTokenAccount, validateMerchantTokenAccount } from "../src/chain/builders.js";

const wallet = new PublicKey("11111111111111111111111111111111");

describe("unsigned instruction builders", () => {
  it("uses the customer as fee payer and creates a fresh purchase id", () => {
    const first = buildAuthorizePurchase(wallet, 10n);
    const second = buildAuthorizePurchase(wallet, 10n);
    expect(first.transaction.feePayer?.equals(wallet)).toBe(true);
    expect(first.purchaseId).toHaveLength(16);
    expect(Buffer.from(first.purchaseId!).equals(Buffer.from(second.purchaseId!))).toBe(false);
  });

  it("builds customer credit and repayment transactions without signatures", () => {
    expect(buildCreateCustomerCredit(wallet).transaction.signatures).toHaveLength(0);
    expect(buildRepayPurchase(wallet, 10n).transaction.signatures).toHaveLength(0);
  });

  it("validates the derived merchant token account", () => {
    const account = deriveMerchantTokenAccount(wallet, wallet);
    expect(validateMerchantTokenAccount(account, wallet, wallet)).toBe(true);
    expect(validateMerchantTokenAccount(wallet, wallet, wallet)).toBe(false);
  });
});
