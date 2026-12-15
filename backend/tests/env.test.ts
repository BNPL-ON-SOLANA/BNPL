import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.js";

describe("environment defaults", () => {
  it("defaults the database path and order TTL", () => {
    const env = loadEnv({ RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "mock" });
    expect(env.DATABASE_PATH).toBe("./data/bnpl.sqlite");
    expect(env.ICON_URL).toBe("https://example.com/icon.png");
    expect(env.ORDER_TTL_SECONDS).toBe(900);
    expect(env.CONFIRM_SWEEP_SECONDS).toBe(15);
  });

  it("uses ICON_URL when configured", () => {
    const required = { RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "mock" };
    expect(loadEnv({ ...required, ICON_URL: "https://merchant.example/icon.png" }).ICON_URL).toBe("https://merchant.example/icon.png");
  });

  it("uses ORDER_TTL_SECONDS and supports the previous pending order name", () => {
    const required = { RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "mock" };
    expect(loadEnv({ ...required, ORDER_TTL_SECONDS: "60" }).ORDER_TTL_SECONDS).toBe(60);
    expect(loadEnv({ ...required, PENDING_ORDER_TTL_SECONDS: "30" }).ORDER_TTL_SECONDS).toBe(30);
  });

  it("uses DATABASE_PATH when configured", () => {
    const required = { RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "mock" };
    expect(loadEnv({ ...required, DATABASE_PATH: "/var/data/bnpl.sqlite" }).DATABASE_PATH).toBe("/var/data/bnpl.sqlite");
  });

  it("requires a merchant wallet in real mode", () => {
    expect(() => loadEnv({ RPC_URL: "https://api.devnet.solana.com", PROGRAM_ID: "program", POOL_ADDRESS: "pool", SETTLEMENT_MINT: "mint", CHAIN_MODE: "real" })).toThrow("MERCHANT_WALLET");
  });
});
