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

export const instructionAccounts = {
  initialize_pool: ["admin", "pool_config", "settlement_mint", "vault_token_account", "system_program", "token_program", "associated_token_program", "program_data"],
  create_customer_credit: ["customer", "customer_credit", "system_program"],
  set_credit_limit: ["admin", "pool_config", "customer", "customer_credit"],
  register_merchant: ["merchant", "merchant_account", "system_program"],
  set_merchant_active: ["admin", "pool_config", "merchant", "merchant_account"],
  deposit_liquidity: ["provider", "pool_config", "vault_token_account", "provider_token_account", "settlement_mint", "token_program"],
  withdraw_liquidity: ["admin", "pool_config", "vault_token_account", "recipient_token_account", "settlement_mint", "token_program"],
  authorize_purchase: ["customer", "pool_config", "customer_credit", "merchant", "merchant_account", "purchase_record", "vault_token_account", "merchant_token_account", "settlement_mint", "clock", "system_program", "token_program"],
  repay_purchase: ["customer", "pool_config", "customer_credit", "purchase_record", "customer_token_account", "vault_token_account", "settlement_mint", "token_program"],
  mark_overdue: ["caller", "customer", "customer_credit", "purchase_record", "clock"],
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
  UnauthorizedPoolInitialization: 6026,
} as const;
