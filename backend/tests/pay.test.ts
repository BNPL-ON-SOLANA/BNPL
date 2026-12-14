import { PublicKey } from "@solana/web3.js";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import { MockChainReader } from "../src/chain/reader.js";
import { vi } from "vitest";
import { PROGRAM_ID } from "../src/chain/contract.js";

const account = new PublicKey("11111111111111111111111111111111").toBase58();

describe("Solana Pay request", () => {
  it("returns merchant label and icon", async () => {
    const response = await request(createApp()).get("/pay/demo-merchant");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ label: "Demo BNPL Merchant", icon: "https://example.com/icon.png" });
  });

  it("uses the configured merchant icon URL", async () => {
    const response = await request(createApp({ iconUrl: "https://merchant.example/icon.png" })).get("/pay/demo-merchant");
    expect(response.status).toBe(200);
    expect(response.body.icon).toBe("https://merchant.example/icon.png");
  });

  it("returns an unsigned base64 transaction", async () => {
    const response = await request(createApp()).post("/pay/demo-merchant").query({ amount: 250, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account });
    expect(response.status).toBe(200);
    expect(response.body.transaction).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(response.body.message).toContain("sign");
    const transaction = (await import("@solana/web3.js")).Transaction.from(Buffer.from(response.body.transaction, "base64"));
    expect(transaction.signatures.some(({ signature }) => signature !== null)).toBe(false);
    expect(transaction.instructions[0].programId.toBase58()).toBe(PROGRAM_ID);
  });

  it("returns safe errors for invalid input", async () => {
    const response = await request(createApp()).post("/pay/demo-merchant").query({ amount: 10, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account: "not a key" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_PUBLIC_KEY");
    expect(JSON.stringify(response.body)).not.toContain("stack");
  });

  it("rejects an unknown merchant", async () => {
    const response = await request(createApp()).get("/pay/unknown");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("MERCHANT_NOT_REGISTERED");
  });

  it("refuses an unregistered merchant account", async () => {
    const reader = new MockChainReader();
    vi.spyOn(reader, "getMerchantAccount").mockResolvedValue(null);
    const response = await request(createApp({ chainReader: reader })).post("/pay/demo-merchant").query({ amount: 10, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("MERCHANT_NOT_REGISTERED");
  });

  it("builds a real mode transaction with a fetched blockhash", async () => {
    const response = await request(createApp({ chainMode: "real", connection: { getLatestBlockhash: async () => ({ blockhash: account }), getAccountInfo: async () => ({ data: Buffer.alloc(0) }) } as any })).post("/pay/demo-merchant").query({ amount: 10, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account });
    expect(response.status).toBe(200);
    expect(response.body.transaction).toBeTypeOf("string");
  });

  it("refuses real payment when the merchant token account is missing", async () => {
    const response = await request(createApp({ chainMode: "real", connection: { getLatestBlockhash: async () => ({ blockhash: account }), getAccountInfo: async () => null } as any })).post("/pay/demo-merchant").query({ amount: 10, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("MERCHANT_TOKEN_ACCOUNT_MISSING");
  });

  it("rejects a reference that has no pending order", async () => {
    const response = await request(createApp()).post("/purchases/confirm").send({ signature: "a".repeat(64), reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("ORDER_NOT_FOUND");
  });

  it.each([0, -1, 1_000_000_001])("rejects amount %s", async (amount) => {
    const response = await request(createApp()).post("/pay/demo-merchant").query({ amount, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_REQUEST");
  });

  it("never returns a private key or a backend signature", async () => {
    const backendSignature = "c".repeat(88);
    const response = await request(createApp()).post("/pay/demo-merchant").query({ amount: 10, reference: "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ" }).send({ account });
    const body = JSON.stringify(response.body);
    expect(body).not.toContain("privateKey");
    expect(body).not.toContain(backendSignature);
    expect(response.body.transaction).toBeTypeOf("string");
  });
});
