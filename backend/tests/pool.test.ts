import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { assertPoolAddress } from "../src/config/pool.js";
import { findPoolPda } from "../src/chain/pda.js";

const program = new PublicKey("4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM");

describe("pool configuration safety", () => {
  it("accepts the PDA derived from the configured program", () => {
    expect(() => assertPoolAddress(findPoolPda(program), program)).not.toThrow();
  });

  it("rejects a pool address from another program", () => {
    expect(() => assertPoolAddress(new PublicKey("11111111111111111111111111111111"), program)).toThrow("POOL_ADDRESS");
  });
});
