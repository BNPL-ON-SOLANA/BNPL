import { PublicKey } from "@solana/web3.js";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import { SqlitePurchaseStore } from "../src/services/purchase-store.js";
import { MockChainReader } from "../src/chain/reader.js";
import { vi } from "vitest";
import { loadEnv } from "../src/config/env.js";
import { RealChainReader } from "../src/chain/reader.js";
import { accountDiscriminator, findPurchasePda } from "../src/chain/pda.js";

const wallet = new PublicKey("11111111111111111111111111111111").toBase58();
const reference = "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ";

describe("purchase tracking", () => {
  it("confirms a mock signature and returns customer history", async () => {
    const store = new SqlitePurchaseStore(":memory:");
    const app = createApp({ store });
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const confirmed = await request(app).post("/purchases/confirm").send({ signature: "a".repeat(64), reference });
    expect(confirmed.status).toBe(201);
    expect(store.getPendingOrder(reference, Math.floor(Date.now() / 1000))).toBeNull();
    const credit = await request(app).get(`/customers/${wallet}/credit`);
    const history = await request(app).get(`/customers/${wallet}/purchases`);
    expect(credit.body.usedCredit).toBe("50");
    expect(history.body.purchases[0].status).toBe("Outstanding");
  });

  it("reports pending, confirmed, expired, and unknown order status", async () => {
    let now = 100;
    const store = new SqlitePurchaseStore(":memory:", 10, 30);
    const app = createApp({ store, clock: () => now, pendingOrderTtlSeconds: 10, pendingOrderGraceSeconds: 30 });
    const paidReference = "8opHzTAnfzRpPEx21XtnrVTX28YQuCpAjcn1PczScKh";
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });

    const pending = await request(app).get(`/orders/${reference}`);
    expect(pending.status).toBe(200);
    expect(pending.body).toMatchObject({ status: "pending", amount: "50", createdAt: 100, signature: null });

    await request(app).post("/purchases/confirm").send({ signature: "a".repeat(64), reference });
    const confirmed = await request(app).get(`/orders/${reference}`);
    expect(confirmed.body).toMatchObject({ status: "confirmed", amount: "50", createdAt: 100, signature: "a".repeat(64) });

    await request(app).post("/pay/demo-merchant").query({ amount: 60, reference: paidReference }).send({ account: wallet });
    now = 111;
    const expired = await request(app).get(`/orders/${paidReference}`);
    expect(expired.status).toBe(200);
    expect(expired.body).toMatchObject({ status: "expired", amount: "60", createdAt: 100, signature: null });

    const unknown = await request(app).get(`/orders/${"ComputeBudget111111111111111111111111111111"}`);
    expect(unknown.status).toBe(404);
  });

  it("returns real mode purchase history from chain accounts", async () => {
    const purchaseData = Buffer.concat([
      Buffer.from(accountDiscriminator("PurchaseRecord")),
      new PublicKey(wallet).toBuffer(),
      new PublicKey("BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ").toBuffer(),
      Buffer.from("12".repeat(16), "hex"),
      Buffer.from("3200000000000000", "hex"),
      Buffer.from("1400000000000000", "hex"),
      Buffer.alloc(8),
      Buffer.from("e803000000000000", "hex"),
      Buffer.from([0, 1]),
    ]);
    const connection = {
      getProgramAccounts: vi.fn().mockResolvedValue([
        { pubkey: new PublicKey(reference), account: { data: purchaseData } },
      ]),
    } as any;
    const reader = new RealChainReader(
      connection,
      new PublicKey("ComputeBudget111111111111111111111111111111"),
      new PublicKey(wallet),
    );
    const response = await request(createApp({ chainMode: "real", chainReader: reader }))
      .get(`/customers/${wallet}/purchases`);

    expect(response.status).toBe(200);
    expect(response.body.purchases).toMatchObject([
      {
        purchaseId: "12".repeat(16),
        signature: null,
        originalAmount: "50",
        outstandingDebt: "20",
        amountRepaid: "0",
        dueAt: "1000",
        status: "Outstanding",
      },
    ]);
  });

  it("rejects a duplicate signature", async () => {
    const app = createApp();
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const body = { signature: "b".repeat(64), reference };
    expect((await request(app).post("/purchases/confirm").send(body)).status).toBe(201);
    const secondReference = "4Nd1mZQ6vQG4T8rFv8CkW7Yp2u5hJ9sL3xN6bD1aE2fG";
    await request(app).post("/pay/demo-merchant").query({ amount: 60, reference: secondReference }).send({ account: wallet });
    const duplicate = await request(app).post("/purchases/confirm").send({ signature: body.signature, reference: secondReference });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_SIGNATURE");
  });

  it("requires a reference for mock confirmation", async () => {
    const app = createApp();
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const confirmed = await request(app).post("/purchases/confirm").send({ signature: "d".repeat(64) });
    expect(confirmed.status).toBe(400);
    expect(confirmed.body.error.code).toBe("REFERENCE_REQUIRED");
  });

  it("confirms the mock order identified by its reference", async () => {
    const store = new SqlitePurchaseStore(":memory:");
    const reader = new MockChainReader();
    const confirmSpy = vi.spyOn(reader, "confirmPurchase");
    const app = createApp({ store, chainReader: reader });
    const anotherReference = "8opHzTAnfzRpPEx21XtnrVTX28YQuCpAjcn1PczScKh";
    const first = await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const second = await request(app).post("/pay/demo-merchant").query({ amount: 60, reference: anotherReference }).send({ account: wallet });
    const confirmed = await request(app).post("/purchases/confirm").send({ signature: "d".repeat(64), reference });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.purchaseId).toBe(first.body.order.purchaseId);
    expect(confirmed.body.purchaseId).not.toBe(second.body.order.purchaseId);
    expect(confirmSpy).toHaveBeenCalledWith("d".repeat(64), expect.objectContaining({ reference }));
  });

  it("requires a reference in real mode", async () => {
    const app = createApp({ chainMode: "real" });
    const response = await request(app).post("/purchases/confirm").send({ signature: "d".repeat(64) });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("REFERENCE_REQUIRED");
  });

  it("rejects an expired reference and cleans expired rows", async () => {
    let now = 100;
    const env = loadEnv({ RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "mock", ORDER_TTL_SECONDS: "10" });
    const store = new SqlitePurchaseStore(":memory:", env.ORDER_TTL_SECONDS);
    const reader = new MockChainReader();
    const readerSpy = vi.spyOn(reader, "findPendingOrderReference");
    const app = createApp({ store, chainReader: reader, clock: () => now, pendingOrderTtlSeconds: env.ORDER_TTL_SECONDS });
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    now = 111;
    const expired = await request(app).post("/purchases/confirm").send({ signature: "e".repeat(64), reference });
    expect(expired.status).toBe(410);
    expect(expired.body.error.code).toBe("ORDER_EXPIRED");
    expect(readerSpy).not.toHaveBeenCalled();
    const secondReference = "4Nd1mZQ6vQG4T8rFv8CkW7Yp2u5hJ9sL3xN6bD1aE2fG";
    await request(app).post("/pay/demo-merchant").query({ amount: 60, reference: secondReference }).send({ account: wallet });
    expect(store.listPendingOrders(now)).toHaveLength(1);
    expect(store.getPendingOrder(reference, now)).toBeNull();
  });

  it("confirms a late order when the chain has its successful transaction", async () => {
    let now = 100;
    const store = new SqlitePurchaseStore(":memory:", 10, 30);
    const customer = new PublicKey(wallet);
    const referenceKey = new PublicKey(reference);
    const programId = new PublicKey("ComputeBudget111111111111111111111111111111");
    const purchaseId = Buffer.from("00".repeat(16), "hex");
    const purchaseData = Buffer.concat([
      Buffer.from(accountDiscriminator("PurchaseRecord")),
      customer.toBuffer(),
      customer.toBuffer(),
      purchaseId,
      Buffer.from("3200000000000000", "hex"),
      Buffer.from("3200000000000000", "hex"),
      Buffer.alloc(8),
      Buffer.from("e803000000000000", "hex"),
      Buffer.from([0, 1]),
    ]);
    const connection = {
      getSignaturesForAddress: vi.fn().mockResolvedValue([
        { signature: "late-signature", err: null },
      ]),
      getParsedTransaction: vi.fn().mockResolvedValue({
        meta: { err: null },
        transaction: {
          message: {
            accountKeys: [customer, referenceKey].map((pubkey) => ({ pubkey })),
            instructions: [{ programId }],
          },
        },
      }),
      getAccountInfo: vi.fn().mockResolvedValue({ data: purchaseData }),
    };
    const reader = new RealChainReader(connection as any, programId, customer);
    const app = createApp({
      store,
      chainReader: reader,
      chainMode: "real",
      programId,
      clock: () => now,
      pendingOrderTtlSeconds: 10,
      pendingOrderGraceSeconds: 30,
    });
    store.savePendingOrder({
      reference,
      purchaseId: purchaseId.toString("hex"),
      amount: "50",
      merchant: wallet,
      customer: wallet,
      createdAt: 100,
    });
    now = 111;

    const result = await request(app).post("/purchases/confirm")
      .send({ signature: "late-signature", reference });

    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      status: "confirmed",
      purchaseId: purchaseId.toString("hex"),
    });
    expect(connection.getAccountInfo).toHaveBeenCalledWith(
      findPurchasePda(customer, purchaseId, programId),
    );
  });

  it("returns 410 for a late order without a successful on chain transaction", async () => {
    let now = 100;
    const store = new SqlitePurchaseStore(":memory:", 10, 30);
    const reader = new MockChainReader();
    const signatureLookup = vi.spyOn(reader, "findSignatureForReference");
    const app = createApp({
      store,
      chainReader: reader,
      chainMode: "real",
      clock: () => now,
      pendingOrderTtlSeconds: 10,
      pendingOrderGraceSeconds: 30,
    });
    store.savePendingOrder({ reference, purchaseId: "11".repeat(16), amount: "50", merchant: wallet, customer: wallet, createdAt: 100 });
    now = 111;

    const result = await request(app).post("/purchases/confirm")
      .send({ signature: "late-signature", reference });

    expect(result.status).toBe(410);
    expect(result.body.error.code).toBe("ORDER_EXPIRED");
    expect(signatureLookup).toHaveBeenCalledOnce();
  });

  it("returns 404 for an unknown reference without calling the reader", async () => {
    const reader = new MockChainReader();
    const readerSpy = vi.spyOn(reader, "findPendingOrderReference");
    const app = createApp({ chainReader: reader });
    const response = await request(app).post("/purchases/confirm").send({ signature: "f".repeat(64), reference });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("ORDER_NOT_FOUND");
    expect(readerSpy).not.toHaveBeenCalled();
  });

  it("requires a reference when no order is identified", async () => {
    const reader = new MockChainReader();
    const readerSpy = vi.spyOn(reader, "findPendingOrderReference");
    const app = createApp({ chainReader: reader });
    const response = await request(app).post("/purchases/confirm").send({ signature: "g".repeat(64) });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("REFERENCE_REQUIRED");
    expect(readerSpy).not.toHaveBeenCalled();
  });
});
