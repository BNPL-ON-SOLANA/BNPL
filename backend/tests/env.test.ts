import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";

describe("environment defaults", () => {
  it("defaults the database path and pending order TTL", () => {
    const env = loadEnv({ RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "mock" });
    expect(env.DB_PATH).toBe("purchases.sqlite");
    expect(env.PENDING_ORDER_TTL_SECONDS).toBe(900);
  });

  it("requires a merchant wallet in real mode", () => {
    expect(() => loadEnv({ RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "real" })).toThrow("MERCHANT_WALLET");
  });
});
