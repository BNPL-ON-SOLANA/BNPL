import { loadEnv } from "./config/env.js";
import { createApp } from "./server.js";
import { SqlitePurchaseStore } from "./services/purchase-store.js";
import { Connection, PublicKey } from "@solana/web3.js";
import { MockChainReader, RealChainReader } from "./chain/reader.js";

const env = loadEnv();
const programId = new PublicKey(env.PROGRAM_ID);
const reader = env.CHAIN_MODE === "real" ? new RealChainReader(new Connection(env.RPC_URL), programId) : new MockChainReader();
createApp(new SqlitePurchaseStore(process.env.DB_PATH ?? "purchases.sqlite"), reader, new PublicKey(env.SETTLEMENT_MINT)).listen(env.PORT, () => {
  console.log(`Backend listening on port ${env.PORT}`);
});
