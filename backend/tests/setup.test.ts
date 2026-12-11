import { PublicKey, Transaction } from "@solana/web3.js";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/server.js";
import { MockChainReader } from "../src/chain/reader.js";

const account = new PublicKey("11111111111111111111111111111111");

describe("credit account setup", () => {
  it("returns Solana Pay metadata", async () => {
    const response = await request(createApp()).get("/setup/credit-account");
    expect(response.body).toMatchObject({ label: "Create BNPL credit account" });
  });

  it("returns an unsigned transaction with a fake connection blockhash", async () => {
    const reader = new MockChainReader(null);
    const connection = { getLatestBlockhash: vi.fn().mockResolvedValue({ blockhash: account.toBase58() }) } as any;
    const response = await request(createApp({ chainReader: reader, chainMode: "real", connection })).post("/setup/credit-account").send({ account: account.toBase58() });
    expect(response.status).toBe(200);
    const transaction = Transaction.from(Buffer.from(response.body.transaction, "base64"));
    expect(transaction.feePayer?.equals(account)).toBe(true);
    expect(transaction.signatures.some(({ signature }) => signature !== null)).toBe(false);
    expect(connection.getLatestBlockhash).toHaveBeenCalled();
  });

  it("refuses an existing credit account", async () => {
    const response = await request(createApp()).post("/setup/credit-account").send({ account: account.toBase58() });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("CREDIT_ACCOUNT_EXISTS");
  });
});
