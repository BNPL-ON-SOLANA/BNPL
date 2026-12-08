import { loadEnv } from "./config/env.js";
import { createApp } from "./server.js";
import { SqlitePurchaseStore } from "./services/purchase-store.js";
import { Connection, PublicKey } from "@solana/web3.js";
import { MockChainReader, RealChainReader } from "./chain/reader.js";

const env = loadEnv();
const programId = new PublicKey(env.PROGRAM_ID);
const poolAddress = new PublicKey(env.POOL_ADDRESS);
const reader = env.CHAIN_MODE === "real" ? new RealChainReader(new Connection(env.RPC_URL), programId, poolAddress) : new MockChainReader();
createApp(new SqlitePurchaseStore(env.DB_PATH, env.PENDING_ORDER_TTL_SECONDS, env.PENDING_ORDER_GRACE_SECONDS), reader, new PublicKey(env.SETTLEMENT_MINT), env.CHAIN_MODE, () => Math.floor(Date.now() / 1000), env.PENDING_ORDER_TTL_SECONDS, env.PENDING_ORDER_GRACE_SECONDS, programId).listen(env.PORT, () => {
  console.log(`Backend listening on port ${env.PORT}`);
});
