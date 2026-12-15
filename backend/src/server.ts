import express from "express";
import cors from "cors";
import { PublicKey } from "@solana/web3.js";
import { ApiError } from "./errors/api-error.js";
import { healthRouter } from "./routes/health.js";
import { createPayRouter } from "./routes/pay.js";
import { createPurchaseRouter } from "./routes/purchases.js";
import { createSetupRouter } from "./routes/setup.js";
import { createRepayRouter } from "./routes/repay.js";
import { SqlitePurchaseStore, type PurchaseStore } from "./services/purchase-store.js";
import { MockChainReader } from "./chain/reader.js";
import type { ChainReader } from "./chain/reader.js";
import type { BackendOptions } from "./config/options.js";
import { PROGRAM_ID } from "./chain/contract.js";

export function createApp(options: BackendOptions = {}) {
  const pendingOrderTtlSeconds = options.pendingOrderTtlSeconds ?? 900;
  const pendingOrderGraceSeconds = options.pendingOrderGraceSeconds ?? 3600;
  const purchaseStore = options.store ?? new SqlitePurchaseStore(":memory:", pendingOrderTtlSeconds, pendingOrderGraceSeconds);
  const chainReader = options.chainReader ?? new MockChainReader();
  const settlementMint = options.settlementMint ?? new PublicKey("11111111111111111111111111111111");
  const chainMode = options.chainMode ?? "mock";
  const clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
  const programId = options.programId ?? new PublicKey(PROGRAM_ID);
  const resolvedOptions = { ...options, store: purchaseStore, chainReader, settlementMint, chainMode, clock, pendingOrderTtlSeconds, pendingOrderGraceSeconds, programId };
  const app = express();
  const allowedFrontendOrigin = options.frontendOrigin ?? process.env.FRONTEND_ORIGIN;
  const isDevelopment = options.isDevelopment ?? process.env.NODE_ENV !== "production";
  app.use(cors({
    origin(origin, callback) {
      if (!origin) return callback(null, false);
      if (origin === allowedFrontendOrigin) return callback(null, true);
      if (isDevelopment) {
        try {
          const parsed = new URL(origin);
          if (parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
            return callback(null, true);
          }
        } catch {
          return callback(null, false);
        }
      }
      return callback(null, false);
    },
  }));
  app.use(express.json());
  app.use(healthRouter);
  // Wallets call these endpoints directly and they only return a label or an unsigned transaction.
  app.use("/pay", cors());
  app.use("/repay", cors());
  app.use(createPayRouter(resolvedOptions));
  app.use(createRepayRouter(resolvedOptions));
  app.use(createPurchaseRouter(resolvedOptions));
  app.use(createSetupRouter(resolvedOptions));
  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.parse.failed") {
      response.status(400).json({ error: { code: "MALFORMED_JSON", message: "Request body is not valid JSON" } });
      return;
    }
    if (error instanceof ApiError) {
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
