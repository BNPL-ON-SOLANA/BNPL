import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { RealChainReader } from "../src/chain/reader.js";
import { ChainError } from "../src/errors/chain-error.js";
import type { PendingOrder } from "../src/services/purchase-store.js";

const customer = new PublicKey("11111111111111111111111111111111");
const reference = new PublicKey("BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ");
const program = new PublicKey("ComputeBudget111111111111111111111111111111");
const order: PendingOrder = { reference: reference.toBase58(), purchaseId: "00".repeat(16), amount: "50", merchant: customer.toBase58(), customer: customer.toBase58(), createdAt: 100 };

function fakeConnection(transaction: unknown) {
  return { getParsedTransaction: vi.fn().mockResolvedValue(transaction) } as any;
}

function transaction(keys = [customer, reference], instructionProgram = program, meta: unknown = {}) {
  return { meta, transaction: { message: { accountKeys: keys.map((pubkey) => ({ pubkey })), instructions: [{ programId: instructionProgram }] } } };
}

async function errorCode(action: () => Promise<unknown>) {
  try { await action(); throw new Error("expected failure"); } catch (error) { expect(error).toBeInstanceOf(ChainError); return (error as ChainError).code; }
}

describe("real chain reader errors", () => {
  it.each([
    [null, "TX_NOT_FOUND"],
    [transaction([customer, reference], program, { err: { InstructionError: [0, "failed"] } }), "TX_FAILED"],
    [transaction([customer, reference], customer), "WRONG_PROGRAM"],
  ])("maps transaction errors", async (value, expected) => {
    const reader = new RealChainReader(fakeConnection(value), program, customer);
    expect(await errorCode(() => reader.findPendingOrderReference("sig", [order]))).toBe(expected);
  });

  it("maps RPC failures", async () => {
    const connection = { getParsedTransaction: vi.fn().mockRejectedValue(new Error("network")) } as any;
    const reader = new RealChainReader(connection, program, customer);
    expect(await errorCode(() => reader.findPendingOrderReference("sig", [order]))).toBe("RPC_ERROR");
  });

  it("rejects a missing reference and mismatched fee payer", async () => {
    const missing = new RealChainReader(fakeConnection(transaction([customer], program)), program, customer);
    expect(await errorCode(() => missing.findPendingOrderReference("sig", [order]))).toBe("REFERENCE_MISSING");
    const mismatch = new RealChainReader(fakeConnection(transaction([reference, customer], program)), program, customer);
    expect(await errorCode(() => mismatch.confirmPurchase("sig", order))).toBe("SIGNER_MISMATCH");
  });
});
