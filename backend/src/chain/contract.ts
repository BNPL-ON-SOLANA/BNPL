export const instructions = {
  initialize_pool: "initialize_pool",
  create_customer_credit: "create_customer_credit",
  set_credit_limit: "set_credit_limit",
  register_merchant: "register_merchant",
  deposit_liquidity: "deposit_liquidity",
  withdraw_liquidity: "withdraw_liquidity",
  authorize_purchase: "authorize_purchase(amount u64, purchase_id [u8;16])",
  repay_purchase: "repay_purchase(amount u64)",
} as const;

export const pdaSeeds = {
  pool: ["pool", "admin"],
  credit: ["credit", "customer"],
  merchant: ["merchant", "merchant_wallet"],
  purchase: ["purchase", "customer_credit", "purchase_id"],
} as const;

export type PurchaseStatus = "Outstanding" | "Repaid";

export interface PoolConfig {
  admin: string;
  vault: string;
  repayment_period_seconds: bigint;
}

export interface CustomerCreditAccount {
  owner: string;
  credit_limit: bigint;
  used_credit: bigint;
}

export interface MerchantAccount {
  owner: string;
  active: boolean;
}

export interface PurchaseRecord {
  customer: string;
  merchant: string;
  purchase_id: Uint8Array;
  original_amount: bigint;
  outstanding_debt: bigint;
  amount_repaid: bigint;
  due_at: bigint;
  status: PurchaseStatus;
}
