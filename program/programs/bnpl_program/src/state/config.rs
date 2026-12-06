use crate::errors::BnplError;

pub const PURCHASE_ACTIVE: u8 = 1;
pub const PURCHASE_SETTLED: u8 = 2;
pub const PURCHASE_REFUNDED: u8 = 3;
use anchor_lang::prelude::*;

#[account]
pub struct PoolConfig {
    pub admin: Pubkey,
    pub settlement_mint: Pubkey,
    pub vault: Pubkey,
    pub pool_bump: u8,
    pub vault_authority_bump: u8,
    pub vault_bump: u8,
}
impl PoolConfig {
    pub const SPACE: usize = 8 + 32 * 3 + 3;
}

#[account]
pub struct CustomerCreditAccount {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub limit: u64,
    pub used_amount: u64,
    pub bump: u8,
}
impl CustomerCreditAccount {
    pub const SPACE: usize = 8 + 32 * 2 + 8 * 2 + 1;
}

#[account]
pub struct MerchantAccount {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub settlement_account: Pubkey,
    pub bump: u8,
}
impl MerchantAccount {
    pub const SPACE: usize = 8 + 32 * 3 + 1;
}

#[account]
pub struct PurchaseRecord {
    pub pool: Pubkey,
    pub credit_account: Pubkey,
    pub merchant: Pubkey,
    pub id: u64,
    pub amount: u64,
    pub repaid_amount: u64,
    pub due_date: i64,
    pub status: u8,
    pub bump: u8,
}
impl PurchaseRecord {
    pub const SPACE: usize = 8 + 32 * 3 + 8 * 4 + 2;
    pub fn outstanding(&self) -> Result<u64> {
        self.amount
            .checked_sub(self.repaid_amount)
            .ok_or(BnplError::MathOverflow.into())
    }
}
