import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { MockChainReader, RealChainReader } from "../src/chain/reader.js";
import { ApiError } from "../src/errors/api-error.js";
import type { PendingOrder } from "../src/services/purchase-store.js";
import { accountDiscriminator, findPurchasePda } from "../src/chain/pda.js";

const customer = new PublicKey("11111111111111111111111111111111");
const reference = new PublicKey("BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ");
const program = new PublicKey("ComputeBudget111111111111111111111111111111");
const order: PendingOrder = { reference: reference.toBase58(), purchaseId: "00".repeat(16), amount: "50", merchant: customer.toBase58(), customer: customer.toBase58(), createdAt: 100 };
const u64 = (value: bigint) => { const buffer = Buffer.alloc(8); buffer.writeBigUInt64LE(value); return buffer; };
const i64 = (value: bigint) => { const buffer = Buffer.alloc(8); buffer.writeBigInt64LE(value); return buffer; };

function fakeConnection(transaction: unknown) {
  return { getParsedTransaction: vi.fn().mockResolvedValue(transaction) } as any;
}

function transaction(keys = [customer, reference], instructionProgram = program, meta: unknown = {}) {
  return { meta, transaction: { message: { accountKeys: keys.map((pubkey) => ({ pubkey })), instructions: [{ programId: instructionProgram }] } } };
}

async function errorCode(action: () => Promise<unknown>) {
  try { await action(); throw new Error("expected failure"); } catch (error) { expect(error).toBeInstanceOf(ApiError); return (error as ApiError).code; }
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

  it("finds the first successful signature for a payment reference", async () => {
    const connection = {
      getSignaturesForAddress: vi.fn().mockResolvedValue([
        { signature: "failed", err: { InstructionError: [0, "failed"] } },
        { signature: "successful", err: null },
      ]),
    } as any;
    const reader = new RealChainReader(connection, program, customer);

    await expect(reader.findSignatureForReference(reference))
      .resolves.toBe("successful");
    expect(connection.getSignaturesForAddress).toHaveBeenCalledWith(
      reference,
      { limit: 1 },
      "confirmed",
    );
  });

  it("returns null when the reference has no successful signature", async () => {
    const connection = {
      getSignaturesForAddress: vi.fn().mockResolvedValue([
        { signature: "failed", err: { InstructionError: [0, "failed"] } },
      ]),
    } as any;
    const reader = new RealChainReader(connection, program, customer);
    await expect(reader.findSignatureForReference(reference)).resolves.toBeNull();
  });

  it("returns null for mock signature lookup", async () => {
    await expect(new MockChainReader().findSignatureForReference(reference))
      .resolves.toBeNull();
  });

  it("rejects a missing reference and mismatched fee payer", async () => {
    const missing = new RealChainReader(fakeConnection(transaction([customer], program)), program, customer);
    expect(await errorCode(() => missing.findPendingOrderReference("sig", [order]))).toBe("REFERENCE_MISSING");
    const mismatch = new RealChainReader(fakeConnection(transaction([reference, customer], program)), program, customer);
    expect(await errorCode(() => mismatch.confirmPurchase("sig", order))).toBe("SIGNER_MISMATCH");
  });

  it("reads pool, vault, credit, and merchant accounts", async () => {
    const poolData = Buffer.concat([Buffer.from(accountDiscriminator("PoolConfig")), customer.toBuffer(), customer.toBuffer(), customer.toBuffer(), i64(3600n), u64(5n), Buffer.from([1])]);
    const creditData = Buffer.concat([Buffer.from(accountDiscriminator("CustomerCreditAccount")), customer.toBuffer(), u64(100n), u64(20n), Buffer.from([0, 0, 0, 0, 2])]);
    const merchantData = Buffer.concat([Buffer.from(accountDiscriminator("MerchantAccount")), customer.toBuffer(), Buffer.from([1, 3])]);
    const connection = { getAccountInfo: vi.fn().mockResolvedValue(poolData.length ? { data: poolData } : null), getTokenAccountBalance: vi.fn().mockResolvedValue({ value: { amount: "42" } }) } as any;
    const reader = new RealChainReader(connection, program, customer);
    expect((await reader.getPoolConfig()).minimum_liquidity_reserve).toBe(5n);
    expect(await reader.getVaultBalance()).toBe(42n);
    connection.getAccountInfo.mockResolvedValueOnce({ data: creditData });
    expect((await reader.getCreditAccount(customer))?.used_credit).toBe(20n);
    connection.getAccountInfo.mockResolvedValueOnce({ data: merchantData });
    expect((await reader.getMerchantAccount(customer))?.active).toBe(true);
  });

  it("returns null for missing credit and merchant accounts", async () => {
    const connection = { getAccountInfo: vi.fn().mockResolvedValue(null) } as any;
    const reader = new RealChainReader(connection, program, customer);
    expect(await reader.getCreditAccount(customer)).toBeNull();
    expect(await reader.getMerchantAccount(customer)).toBeNull();
  });

  it("rejects a purchase record mismatch", async () => {
    const purchaseData = Buffer.concat([Buffer.from(accountDiscriminator("PurchaseRecord")), customer.toBuffer(), reference.toBuffer(), Buffer.from(order.purchaseId, "hex"), u64(99n), u64(99n), u64(0n), i64(1000n), Buffer.from([0, 1])]);
    const connection = { getParsedTransaction: vi.fn().mockResolvedValue(transaction([customer, reference], program)), getAccountInfo: vi.fn().mockResolvedValue({ data: purchaseData }) } as any;
    const reader = new RealChainReader(connection, program, customer);
    expect(await errorCode(() => reader.confirmPurchase("sig", order))).toBe("ORDER_MISMATCH");
    expect(connection.getAccountInfo).toHaveBeenLastCalledWith(findPurchasePda(customer, Buffer.from(order.purchaseId, "hex"), program));
  });

  it("loads a decoded purchase record for customer commands", async () => {
    const purchaseData = Buffer.concat([Buffer.from(accountDiscriminator("PurchaseRecord")), customer.toBuffer(), customer.toBuffer(), Buffer.from(order.purchaseId, "hex"), u64(50n), u64(50n), u64(0n), i64(1000n), Buffer.from([0, 1])]);
    const connection = { getAccountInfo: vi.fn().mockResolvedValue({ data: purchaseData }) } as any;
    const reader = new RealChainReader(connection, program, customer);
    const record = await reader.getPurchaseRecord(customer, Buffer.from(order.purchaseId, "hex"));
    expect(record.original_amount).toBe(50n);
    expect(record.status).toBe("Outstanding");
  });

  it("lists customer purchase records with discriminator and customer filters", async () => {
    const purchaseData = Buffer.concat([
      Buffer.from(accountDiscriminator("PurchaseRecord")),
      customer.toBuffer(),
      reference.toBuffer(),
      Buffer.from(order.purchaseId, "hex"),
      u64(50n),
      u64(40n),
      u64(10n),
      i64(1000n),
      Buffer.from([0, 1]),
    ]);
    const connection = {
      getProgramAccounts: vi.fn().mockResolvedValue([
        { pubkey: reference, account: { data: purchaseData } },
      ]),
    } as any;
    const reader = new RealChainReader(connection, program, customer);

    const purchases = await reader.listPurchaseRecords(customer);

    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      customer: customer.toBase58(),
      merchant: reference.toBase58(),
      original_amount: 50n,
      outstanding_debt: 40n,
      amount_repaid: 10n,
      status: "Outstanding",
    });
    expect(connection.getProgramAccounts).toHaveBeenCalledWith(
      program,
      expect.objectContaining({
        filters: [
          {
            memcmp: {
              offset: 0,
              bytes: Buffer.from(accountDiscriminator("PurchaseRecord")).toString("base64"),
              encoding: "base64",
            },
          },
          { memcmp: { offset: 8, bytes: customer.toBase58() } },
        ],
      }),
    );
  });
});
