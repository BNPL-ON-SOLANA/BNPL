import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { buildAuthorizePurchase, buildCreateCustomerCredit, buildDepositLiquidity, buildInitializePool, buildMarkOverdue, buildRegisterMerchant, buildRepayPurchase, buildSetCreditLimit, buildSetMerchantActive, buildWithdrawLiquidity, deriveMerchantTokenAccount, validateMerchantTokenAccount } from "../src/chain/builders.js";
import { PROGRAM_ID } from "../src/chain/contract.js";
import { findAssociatedTokenAddress, findCreditPda, findMerchantPda, findPoolPda, findPurchasePda, findProgramDataAddress, findVaultAta, instructionDiscriminator, TOKEN_PROGRAM_ID } from "../src/chain/pda.js";

const wallet = new PublicKey("11111111111111111111111111111111");
const merchant = new PublicKey("BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ");
const blockhash = wallet.toBase58();

describe("unsigned instruction builders", () => {
  it("uses the customer as fee payer and creates a fresh purchase id", () => {
    const first = buildAuthorizePurchase({ customer: wallet, merchant, settlementMint: wallet, amount: 10n, recentBlockhash: blockhash });
    const second = buildAuthorizePurchase({ customer: wallet, merchant, settlementMint: wallet, amount: 10n, recentBlockhash: blockhash });
    expect(first.transaction.feePayer?.equals(wallet)).toBe(true);
    expect(first.purchaseId).toHaveLength(16);
    expect(Buffer.from(first.purchaseId!).equals(Buffer.from(second.purchaseId!))).toBe(false);
  });

  it("builds customer credit and repayment transactions without signatures", () => {
    expect(buildCreateCustomerCredit(wallet, blockhash).transaction.signatures).toHaveLength(0);
    expect(buildRepayPurchase({ customer: wallet, settlementMint: wallet, amount: 10n, purchaseId: new Uint8Array(16), recentBlockhash: blockhash }).transaction.signatures).toHaveLength(0);
  });

  it("validates the derived merchant token account", () => {
    const account = deriveMerchantTokenAccount(wallet, wallet);
    expect(validateMerchantTokenAccount(account, wallet, wallet)).toBe(true);
    expect(validateMerchantTokenAccount(wallet, wallet, wallet)).toBe(false);
  });

  it("encodes create customer credit with exact accounts and data", () => {
    const built = buildCreateCustomerCredit(wallet, blockhash);
    const instruction = built.transaction.instructions[0];
    expect(instruction.programId.toBase58()).toBe(PROGRAM_ID);
    expect(instruction.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), findCreditPda(wallet).toBase58(), "11111111111111111111111111111111"]);
    expect(instruction.keys.map((key) => [key.isSigner, key.isWritable])).toEqual([[true, true], [false, true], [false, false]]);
    expect(instruction.data).toEqual(instructionDiscriminator("create_customer_credit"));
  });

  it("encodes authorize purchase accounts, flags, and arguments", () => {
    const id = Uint8Array.from({ length: 16 }, (_, index) => index);
    const built = buildAuthorizePurchase({ customer: wallet, merchant, settlementMint: wallet, amount: 10n, purchaseId: id, recentBlockhash: blockhash, reference: merchant });
    const instruction = built.transaction.instructions[0];
    const pool = findPoolPda();
    expect(instruction.programId.toBase58()).toBe(PROGRAM_ID);
    expect(instruction.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), pool.toBase58(), findCreditPda(wallet).toBase58(), merchant.toBase58(), findMerchantPda(merchant).toBase58(), findPurchasePda(wallet, id).toBase58(), findVaultAta(wallet).toBase58(), findAssociatedTokenAddress(merchant, wallet).toBase58(), wallet.toBase58(), "SysvarC1ock11111111111111111111111111111111", "11111111111111111111111111111111", TOKEN_PROGRAM_ID.toBase58(), merchant.toBase58()]);
    expect(instruction.keys.slice(0, 13).map((key) => [key.isSigner, key.isWritable])).toEqual([[true, true], [false, false], [false, true], [false, false], [false, false], [false, true], [false, true], [false, true], [false, false], [false, false], [false, false], [false, false], [false, false]]);
    expect(instruction.data).toEqual(Buffer.concat([instructionDiscriminator("authorize_purchase"), Buffer.from("0a00000000000000", "hex"), Buffer.from(id)]));
  });

  it("encodes repayment accounts and arguments", () => {
    const id = new Uint8Array(16).fill(9);
    const built = buildRepayPurchase({ customer: wallet, settlementMint: wallet, amount: 3n, purchaseId: id, recentBlockhash: blockhash });
    const instruction = built.transaction.instructions[0];
    expect(instruction.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), findPoolPda().toBase58(), findCreditPda(wallet).toBase58(), findPurchasePda(wallet, id).toBase58(), findAssociatedTokenAddress(wallet, wallet).toBase58(), findVaultAta(wallet).toBase58(), wallet.toBase58(), TOKEN_PROGRAM_ID.toBase58()]);
    expect(instruction.keys.map((key) => [key.isSigner, key.isWritable])).toEqual([[true, false], [false, false], [false, true], [false, true], [false, true], [false, true], [false, false], [false, false]]);
    expect(instruction.data).toEqual(Buffer.concat([instructionDiscriminator("repay_purchase"), Buffer.from("0300000000000000", "hex"), Buffer.from(id)]));
  });

  it("encodes initialize pool and liquidity admin builders", () => {
    const initialized = buildInitializePool({ admin: wallet, settlementMint: wallet, repaymentPeriodSeconds: 3600n, minimumLiquidityReserve: 7n, recentBlockhash: blockhash });
    expect(initialized.transaction.instructions[0].keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), findPoolPda().toBase58(), wallet.toBase58(), findVaultAta(wallet).toBase58(), "11111111111111111111111111111111", TOKEN_PROGRAM_ID.toBase58(), "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", findProgramDataAddress().toBase58()]);
    expect(initialized.transaction.instructions[0].data).toEqual(Buffer.concat([instructionDiscriminator("initialize_pool"), Buffer.from("100e000000000000", "hex"), Buffer.from("0700000000000000", "hex")]));
    const deposit = buildDepositLiquidity({ provider: wallet, settlementMint: wallet, amount: 5n, recentBlockhash: blockhash }).transaction.instructions[0];
    expect(deposit.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), findPoolPda().toBase58(), findVaultAta(wallet).toBase58(), findAssociatedTokenAddress(wallet, wallet).toBase58(), wallet.toBase58(), TOKEN_PROGRAM_ID.toBase58()]);
    expect(deposit.keys.map((key) => [key.isSigner, key.isWritable])).toEqual([[true, false], [false, false], [false, true], [false, true], [false, false], [false, false]]);
    expect(deposit.data).toEqual(Buffer.concat([instructionDiscriminator("deposit_liquidity"), Buffer.from("0500000000000000", "hex")]));
    const withdraw = buildWithdrawLiquidity({ admin: wallet, settlementMint: wallet, amount: 4n, recentBlockhash: blockhash }).transaction.instructions[0];
    expect(withdraw.data).toEqual(Buffer.concat([instructionDiscriminator("withdraw_liquidity"), Buffer.from("0400000000000000", "hex")]));
    expect(withdraw.keys[0].isSigner).toBe(true);
  });

  it("encodes merchant and credit administration builders", () => {
    const register = buildRegisterMerchant({ merchant, recentBlockhash: blockhash }).transaction.instructions[0];
    expect(register.keys.map((key) => key.pubkey.toBase58())).toEqual([merchant.toBase58(), findMerchantPda(merchant).toBase58(), "11111111111111111111111111111111"]);
    expect(register.data).toEqual(instructionDiscriminator("register_merchant"));
    const active = buildSetMerchantActive({ admin: wallet, merchant, active: true, recentBlockhash: blockhash }).transaction.instructions[0];
    expect(active.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), findPoolPda().toBase58(), merchant.toBase58(), findMerchantPda(merchant).toBase58()]);
    expect(active.data).toEqual(Buffer.concat([instructionDiscriminator("set_merchant_active"), Buffer.from([1])]));
    const inactive = buildSetMerchantActive({ admin: wallet, merchant, active: false, recentBlockhash: blockhash }).transaction.instructions[0];
    expect(inactive.data).toEqual(Buffer.concat([instructionDiscriminator("set_merchant_active"), Buffer.from([0])]));
    const limit = buildSetCreditLimit({ admin: wallet, customer: merchant, newLimit: 99n, recentBlockhash: blockhash }).transaction.instructions[0];
    expect(limit.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), findPoolPda().toBase58(), merchant.toBase58(), findCreditPda(merchant).toBase58()]);
    expect(limit.data).toEqual(Buffer.concat([instructionDiscriminator("set_credit_limit"), Buffer.from("6300000000000000", "hex")]));
  });

  it("encodes mark overdue with the customer and purchase accounts", () => {
    const id = Uint8Array.from({ length: 16 }, (_, index) => index);
    const built = buildMarkOverdue({ caller: wallet, customer: merchant, purchaseId: id, recentBlockhash: blockhash });
    const instruction = built.transaction.instructions[0];
    expect(instruction.keys.map((key) => key.pubkey.toBase58())).toEqual([wallet.toBase58(), merchant.toBase58(), findCreditPda(merchant).toBase58(), findPurchasePda(merchant, id).toBase58(), "SysvarC1ock11111111111111111111111111111111"]);
    expect(instruction.data).toEqual(Buffer.concat([instructionDiscriminator("mark_overdue"), Buffer.from(id)]));
  });
});
