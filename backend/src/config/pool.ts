import { PublicKey } from "@solana/web3.js";
import { findPoolPda } from "../chain/pda.js";

export function assertPoolAddress(poolAddress: PublicKey, programId: PublicKey): void {
  const expected = findPoolPda(programId);
  if (!poolAddress.equals(expected)) throw new Error(`POOL_ADDRESS does not match the pool PDA for PROGRAM_ID. Expected ${expected.toBase58()}`);
}
