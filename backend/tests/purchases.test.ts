import { PublicKey } from "@solana/web3.js";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

const wallet = new PublicKey("11111111111111111111111111111111").toBase58();
const purchaseId = "0123456789abcdef0123456789abcdef";

describe("purchase tracking", () => {
  it("confirms a mock signature and returns customer history", async () => {
    const app = createApp();
    const confirmed = await request(app).post("/purchases/confirm").send({ signature: "a".repeat(64), customer: wallet, merchant: wallet, purchaseId, amount: 50 });
    expect(confirmed.status).toBe(201);
    const credit = await request(app).get(`/customers/${wallet}/credit`);
    const history = await request(app).get(`/customers/${wallet}/purchases`);
    expect(credit.body.usedCredit).toBe("50");
    expect(history.body.purchases[0].status).toBe("Outstanding");
  });

  it("rejects a duplicate purchase ID", async () => {
    const app = createApp();
    const body = { signature: "b".repeat(64), customer: wallet, merchant: wallet, purchaseId, amount: 50 };
    expect((await request(app).post("/purchases/confirm").send(body)).status).toBe(201);
    const duplicate = await request(app).post("/purchases/confirm").send(body);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_PURCHASE_ID");
  });
});
