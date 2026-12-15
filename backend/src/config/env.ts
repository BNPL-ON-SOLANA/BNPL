import { z } from "zod";

const envSchema = z.object({
  RPC_URL: z.string().url(),
  PROGRAM_ID: z.string().min(1),
  POOL_ADDRESS: z.string().min(1),
  SETTLEMENT_MINT: z.string().min(1),
  CHAIN_MODE: z.enum(["mock", "real"]),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_PATH: z.string().min(1).default("./data/bnpl.sqlite"),
  ORDER_TTL_SECONDS: z.coerce.number().int().positive().optional(),
  PENDING_ORDER_TTL_SECONDS: z.coerce.number().int().positive().optional(),
  PENDING_ORDER_GRACE_SECONDS: z.coerce.number().int().nonnegative().default(3600),
  CONFIRM_SWEEP_SECONDS: z.coerce.number().int().positive().default(15),
  MERCHANT_WALLET: z.string().min(1).optional(),
  FRONTEND_ORIGIN: z.string().url().optional(),
  ICON_URL: z.string().url().default("https://example.com/icon.png"),
});

export type AppEnv = Omit<z.infer<typeof envSchema>, "ORDER_TTL_SECONDS"> & { ORDER_TTL_SECONDS: number };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
  }
  if (result.data.CHAIN_MODE === "real" && !result.data.MERCHANT_WALLET) throw new Error("Invalid environment: MERCHANT_WALLET");
  return {
    ...result.data,
    ORDER_TTL_SECONDS: result.data.ORDER_TTL_SECONDS ?? result.data.PENDING_ORDER_TTL_SECONDS ?? 900,
  };
}
