import express from "express";
import { ApiError } from "./errors/api-error.js";
import { healthRouter } from "./routes/health.js";
import { payRouter } from "./routes/pay.js";
import { createPurchaseRouter } from "./routes/purchases.js";
import { SqlitePurchaseStore, type PurchaseStore } from "./services/purchase-store.js";

export function createApp(store: PurchaseStore = new SqlitePurchaseStore(":memory:")) {
  const app = express();
  app.use(express.json());
  app.use(healthRouter);
  app.use(payRouter);
  app.use(createPurchaseRouter(store));
  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof ApiError) {
      response.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
      return;
    }
    response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
  });
  return app;
}
