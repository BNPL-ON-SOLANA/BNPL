import express from "express";
import cors from "cors";
import { PublicKey } from "@solana/web3.js";
import { ApiError } from "./errors/api-error.js";
import { healthRouter } from "./routes/health.js";
import { createPayRouter } from "./routes/pay.js";
import { createPurchaseRouter } from "./routes/purchases.js";
import { SqlitePurchaseStore, type PurchaseStore } from "./services/purchase-store.js";
import { MockChainReader } from "./chain/reader.js";
import type { ChainReader } from "./chain/reader.js";
import { MerchantService } from "./services/merchant-service.js";
import { ChainError } from "./errors/chain-error.js";

export type ChainMode = "mock" | "real";

export function createApp(store: PurchaseStore | undefined = undefined, chainReader: ChainReader = new MockChainReader(), settlementMint = new PublicKey("11111111111111111111111111111111"), chainMode: ChainMode = "mock", clock: () => number = () => Math.floor(Date.now() / 1000), pendingOrderTtlSeconds = 900, pendingOrderGraceSeconds = 3600, programId = new PublicKey("11111111111111111111111111111111")) {
  const purchaseStore = store ?? new SqlitePurchaseStore(":memory:", pendingOrderTtlSeconds, pendingOrderGraceSeconds);
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(healthRouter);
  app.use(createPayRouter(new MerchantService(), chainReader, purchaseStore, settlementMint, clock, chainMode, programId));
  app.use(createPurchaseRouter(purchaseStore, chainReader, chainMode, clock));
  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.parse.failed") {
      response.status(400).json({ error: { code: "MALFORMED_JSON", message: "Request body is not valid JSON" } });
      return;
    }
    if (error instanceof ApiError) {
      response.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
      return;
    }
    if (error instanceof ChainError) {
      response.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
      return;
    }
    if (typeof error === "object" && error !== null && "code" in error && String(error.code).startsWith("SQLITE_CONSTRAINT")) {
      if (error instanceof Error && error.message.includes("purchases.signature")) {
        response.status(409).json({ error: { code: "DUPLICATE_SIGNATURE", message: "This transaction signature was already used" } });
        return;
      }
      response.status(409).json({ error: { code: "CONFLICT", message: "The order already exists" } });
      return;
    }
    response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
  });
  return app;
}
