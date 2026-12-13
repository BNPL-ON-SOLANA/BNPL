import { loadEnv } from "./config/env.js";
import { createApp } from "./server.js";
import { SqlitePurchaseStore } from "./services/purchase-store.js";
import { Connection, PublicKey } from "@solana/web3.js";
import { MockChainReader, RealChainReader } from "./chain/reader.js";
import { assertPoolAddress } from "./config/pool.js";

const env = loadEnv();
const programId = new PublicKey(env.PROGRAM_ID);
const poolAddress = new PublicKey(env.POOL_ADDRESS);
if (env.CHAIN_MODE === "real") assertPoolAddress(poolAddress, programId);
const connection = new Connection(env.RPC_URL);
const reader = env.CHAIN_MODE === "real" ? new RealChainReader(connection, programId, poolAddress) : new MockChainReader();
createApp({
  store: new SqlitePurchaseStore(env.DB_PATH, env.PENDING_ORDER_TTL_SECONDS, env.PENDING_ORDER_GRACE_SECONDS),
  chainReader: reader,
  settlementMint: new PublicKey(env.SETTLEMENT_MINT),
  chainMode: env.CHAIN_MODE,
  programId,
  connection,
  merchantWallet: env.MERCHANT_WALLET ? new PublicKey(env.MERCHANT_WALLET) : undefined,
  frontendOrigin: env.FRONTEND_ORIGIN,
}).listen(env.PORT, () => {
  console.log(`Backend listening on port ${env.PORT}`);
});
