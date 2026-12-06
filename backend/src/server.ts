import express from "express";
import { ApiError } from "./errors/api-error.js";
import { healthRouter } from "./routes/health.js";
import { createPayRouter } from "./routes/pay.js";
import { createPurchaseRouter } from "./routes/purchases.js";
import { SqlitePurchaseStore, type PurchaseStore } from "./services/purchase-store.js";
import { MockChainReader } from "./chain/reader.js";
import type { ChainReader } from "./chain/reader.js";
import { MerchantService } from "./services/merchant-service.js";

export function createApp(store: PurchaseStore = new SqlitePurchaseStore(":memory:"), chainReader: ChainReader = new MockChainReader()) {
  const app = express();
  app.use(express.json());
  app.use(healthRouter);
  app.use(createPayRouter(new MerchantService(), chainReader, store));
  app.use(createPurchaseRouter(store, chainReader));
  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof ApiError) {
      response.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
      return;
    }
    if (typeof error === "object" && error !== null && "code" in error && String(error.code).startsWith("SQLITE_CONSTRAINT")) {
      response.status(409).json({ error: { code: "CONFLICT", message: "The order already exists" } });
      return;
    }
    response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
  });
  return app;
}
