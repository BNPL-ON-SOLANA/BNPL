import type { Connection, PublicKey } from "@solana/web3.js";
import type { ChainReader } from "../chain/reader.js";
import type { PurchaseStore } from "../services/purchase-store.js";

export type ChainMode = "mock" | "real";

export interface BackendOptions {
  store?: PurchaseStore;
  chainReader?: ChainReader;
  settlementMint?: PublicKey;
  chainMode?: ChainMode;
  clock?: () => number;
  pendingOrderTtlSeconds?: number;
  pendingOrderGraceSeconds?: number;
  programId?: PublicKey;
  connection?: Connection;
  merchantWallet?: PublicKey;
  frontendOrigin?: string;
  iconUrl?: string;
  isDevelopment?: boolean;
}
