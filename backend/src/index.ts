import { loadEnv } from "./config/env.js";
import { createApp } from "./server.js";
import { SqlitePurchaseStore } from "./services/purchase-store.js";

const env = loadEnv();
createApp(new SqlitePurchaseStore(process.env.DB_PATH ?? "purchases.sqlite")).listen(env.PORT, () => {
  console.log(`Backend listening on port ${env.PORT}`);
});
