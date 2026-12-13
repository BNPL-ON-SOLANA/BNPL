use anchor_lang::prelude::*;

/// Singleton pool configuration. PDA seeds: ["pool"].
#[account]
pub struct PoolConfig {
    pub admin: Pubkey,
    pub settlement_mint: Pubkey,
    pub vault_token_account: Pubkey,
    pub repayment_period_seconds: i64,
    pub minimum_liquidity_reserve: u64,
    pub bump: u8,
}
impl PoolConfig {
    pub const SPACE: usize = 8 + 32 * 3 + 8 + 8 + 1;
}

/// PDA seeds: ["credit", customer].
#[account]
pub struct CustomerCreditAccount {
    pub owner: Pubkey,
    pub credit_limit: u64,
    pub used_credit: u64,
    /// Number of purchases currently flagged overdue. While non-zero the customer
    /// cannot authorize new purchases. (Addition to the spec, for due-date enforcement.)
    pub overdue_count: u32,
    pub bump: u8,
}
impl CustomerCreditAccount {
    pub const SPACE: usize = 8 + 32 + 8 + 8 + 4 + 1;
}

/// PDA seeds: ["merchant", merchant_wallet].
#[account]
pub struct MerchantAccount {
    pub owner: Pubkey,
    /// Set by the administrator; only active merchants can receive BNPL settlement.
    pub active: bool,
    pub bump: u8,
}
impl MerchantAccount {
    pub const SPACE: usize = 8 + 32 + 1 + 1;
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum PurchaseStatus {
    Outstanding,
    Repaid,
    /// Past its due date and flagged by `mark_overdue`. Still repayable.
    Overdue,
}

/// PDA seeds: ["purchase", customer, purchase_id].
#[account]
pub struct PurchaseRecord {
    pub customer: Pubkey,
    pub merchant: Pubkey,
    pub purchase_id: [u8; 16],
    pub original_amount: u64,
    pub outstanding_debt: u64,
    pub amount_repaid: u64,
    pub due_at: i64,
    pub status: PurchaseStatus,
    pub bump: u8,
}
impl PurchaseRecord {
    pub const SPACE: usize = 8 + 32 + 32 + 16 + 8 + 8 + 8 + 8 + 1 + 1;
}
