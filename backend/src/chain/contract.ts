export const PROGRAM_ID = "4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM";

export const pdaSeeds = {
  pool: ["pool"],
  credit: ["credit", "customer"],
  merchant: ["merchant", "merchant_wallet"],
  purchase: ["purchase", "customer", "purchase_id"],
} as const;

export const instructions = {
  initialize_pool: ["repayment_period_seconds:i64", "minimum_liquidity_reserve:u64"],
  create_customer_credit: [],
  set_credit_limit: ["new_limit:u64"],
  register_merchant: [],
  set_merchant_active: ["active:bool"],
  deposit_liquidity: ["amount:u64"],
  withdraw_liquidity: ["amount:u64"],
  authorize_purchase: ["amount:u64", "purchase_id:[u8;16]"],
  repay_purchase: ["amount:u64", "purchase_id:[u8;16]"],
  mark_overdue: ["purchase_id:[u8;16]"],
} as const;

export type PurchaseStatus = "Outstanding" | "Repaid" | "Overdue";

export interface PoolConfig {
  admin: string;
  settlement_mint: string;
  vault_token_account: string;
  repayment_period_seconds: bigint;
  minimum_liquidity_reserve: bigint;
  bump: number;
}

export interface CustomerCreditAccount {
  owner: string;
  credit_limit: bigint;
  used_credit: bigint;
  overdue_count: number;
  bump: number;
}

export interface MerchantAccount {
  owner: string;
  active: boolean;
  bump: number;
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
  bump: number;
}

export const errorCodes = {
  PoolAlreadyInitialized: 6000,
  InvalidRepaymentPeriod: 6001,
  CustomerAccountAlreadyExists: 6002,
  UnauthorizedCreditLimitUpdate: 6003,
  CreditLimitBelowUsedCredit: 6004,
  MerchantAccountAlreadyExists: 6005,
  InvalidLiquidityAmount: 6006,
  UnauthorizedLiquidityWithdrawal: 6007,
  InsufficientWithdrawableLiquidity: 6008,
  InvalidTokenAccount: 6009,
  InvalidPurchaseAmount: 6010,
  WrongCustomer: 6011,
  MerchantNotRegistered: 6012,
  CreditLimitExceeded: 6013,
  InsufficientVaultLiquidity: 6014,
  InvalidSettlementAccount: 6015,
  DuplicatePurchase: 6016,
  WrongRepayer: 6017,
  InvalidRepaymentAmount: 6018,
  RepaymentExceedsDebt: 6019,
  InvalidCustomerTokenAccount: 6020,
  MathOverflow: 6021,
  UnauthorizedMerchantUpdate: 6022,
  CustomerHasOverduePurchase: 6023,
  PurchaseNotOutstanding: 6024,
  PurchaseNotOverdue: 6025,
} as const;
