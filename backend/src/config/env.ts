import { z } from "zod";

const envSchema = z.object({
  RPC_URL: z.string().url(),
  PROGRAM_ID: z.string().min(1),
  POOL_ADDRESS: z.string().min(1),
  SETTLEMENT_MINT: z.string().min(1),
  CHAIN_MODE: z.enum(["mock", "real"]),
  PORT: z.coerce.number().int().positive().default(3000),
  DB_PATH: z.string().min(1).default("purchases.sqlite"),
  PENDING_ORDER_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  PENDING_ORDER_GRACE_SECONDS: z.coerce.number().int().nonnegative().default(3600),
  MERCHANT_WALLET: z.string().min(1).optional(),
  FRONTEND_ORIGIN: z.string().url().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
  }
  if (result.data.CHAIN_MODE === "real" && !result.data.MERCHANT_WALLET) throw new Error("Invalid environment: MERCHANT_WALLET");
  return result.data;
}
