import { describe, expect, it } from "vitest";
import { DEVNET_GENESIS_HASH, isAllowedAdminRpc } from "../src/config/admin-network.js";

describe("admin network safety", () => {
  it("allows devnet and local validators", () => {
    expect(isAllowedAdminRpc("https://api.devnet.solana.com", DEVNET_GENESIS_HASH)).toBe(true);
    expect(isAllowedAdminRpc("http://localhost:8899", "unknown")).toBe(true);
    expect(isAllowedAdminRpc("http://127.0.0.1:8899", "unknown")).toBe(true);
  });

  it("rejects other networks", () => {
    expect(isAllowedAdminRpc("https://api.mainnet-beta.solana.com", "unknown")).toBe(false);
  });
});
