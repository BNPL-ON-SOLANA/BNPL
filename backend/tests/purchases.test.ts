import { PublicKey } from "@solana/web3.js";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

const wallet = new PublicKey("11111111111111111111111111111111").toBase58();
const reference = "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ";

describe("purchase tracking", () => {
  it("confirms a mock signature and returns customer history", async () => {
    const app = createApp();
    const order = await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const confirmed = await request(app).post("/purchases/confirm").send({ signature: "a".repeat(64), reference });
    expect(confirmed.status).toBe(201);
    const credit = await request(app).get(`/customers/${wallet}/credit`);
    const history = await request(app).get(`/customers/${wallet}/purchases`);
    expect(credit.body.usedCredit).toBe("0");
    expect(history.body.purchases[0].status).toBe("Outstanding");
  });

  it("rejects a duplicate purchase ID", async () => {
    const app = createApp();
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const body = { signature: "b".repeat(64), reference };
    expect((await request(app).post("/purchases/confirm").send(body)).status).toBe(201);
    const duplicate = await request(app).post("/purchases/confirm").send(body);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_PURCHASE_ID");
  });

  it("can resolve the latest mock order without a reference", async () => {
    const app = createApp();
    await request(app).post("/pay/demo-merchant").query({ amount: 50, reference }).send({ account: wallet });
    const confirmed = await request(app).post("/purchases/confirm").send({ signature: "d".repeat(64) });
    expect(confirmed.status).toBe(201);
  });

  it("requires a reference in real mode", async () => {
    const app = createApp(undefined, undefined, undefined, "real");
    const response = await request(app).post("/purchases/confirm").send({ signature: "d".repeat(64) });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("REFERENCE_REQUIRED");
  });
});
