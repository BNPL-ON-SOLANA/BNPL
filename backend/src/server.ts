import express from "express";
import { loadEnv } from "./config/env.js";
import { healthRouter } from "./routes/health.js";

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use(healthRouter);
  return app;
}

if (process.env.NODE_ENV !== "test") {
  const env = loadEnv();
  createApp().listen(env.PORT, () => {
    console.log(`Backend listening on port ${env.PORT}`);
  });
}
