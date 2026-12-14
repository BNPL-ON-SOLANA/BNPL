import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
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
mkdirSync(dirname(env.DATABASE_PATH), { recursive: true });
createApp({
  store: new SqlitePurchaseStore(env.DATABASE_PATH, env.ORDER_TTL_SECONDS, env.PENDING_ORDER_GRACE_SECONDS),
  chainReader: reader,
  settlementMint: new PublicKey(env.SETTLEMENT_MINT),
  chainMode: env.CHAIN_MODE,
  programId,
  connection,
  merchantWallet: env.MERCHANT_WALLET ? new PublicKey(env.MERCHANT_WALLET) : undefined,
  frontendOrigin: env.FRONTEND_ORIGIN,
  iconUrl: env.ICON_URL,
}).listen(env.PORT, "0.0.0.0", () => {
  console.log(`Backend listening on 0.0.0.0:${env.PORT}; chain mode=${env.CHAIN_MODE}; program id=${programId.toBase58()}; FRONTEND_ORIGIN set=${Boolean(env.FRONTEND_ORIGIN)}`);
});
