import express from "express";
import { healthRouter } from "./routes/health.js";
import { payRouter } from "./routes/pay.js";

export const app = express();

app.use(express.json());
app.use(healthRouter);
app.use(payRouter);
