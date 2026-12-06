use anchor_lang::prelude::*;

mod errors;
mod instructions;
mod state;
use instructions::*;

pub const POOL_SEED: &[u8] = b"pool";
pub const VAULT_AUTHORITY_SEED: &[u8] = b"vault-authority";
pub const VAULT_SEED: &[u8] = b"vault";
pub const CREDIT_SEED: &[u8] = b"credit";
pub const MERCHANT_SEED: &[u8] = b"merchant";
pub const PURCHASE_SEED: &[u8] = b"purchase";

declare_id!("4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM");

#[program]
pub mod bnpl_program {
    use super::*;
    pub fn initialize_pool(ctx: Context<InitializePool>) -> Result<()> {
        instructions::initialize_pool(ctx)
    }
    pub fn create_customer_credit_account(ctx: Context<CreateCustomerCreditAccount>) -> Result<()> {
        instructions::create_customer_credit_account(ctx)
    }
    pub fn set_credit_limit(ctx: Context<SetCreditLimit>, limit: u64) -> Result<()> {
        instructions::set_credit_limit(ctx, limit)
    }
    pub fn register_merchant(ctx: Context<RegisterMerchant>) -> Result<()> {
        instructions::register_merchant(ctx)
    }
    pub fn authorize_purchase(
        ctx: Context<AuthorizePurchase>,
        id: u64,
        amount: u64,
        term: i64,
    ) -> Result<()> {
        instructions::authorize_purchase(ctx, id, amount, term)
    }
    pub fn repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
        instructions::repay(ctx, amount)
    }
    pub fn refund_purchase(ctx: Context<RefundPurchase>, amount: u64) -> Result<()> {
        instructions::refund_purchase(ctx, amount)
    }
    pub fn cancel_purchase(ctx: Context<RefundPurchase>) -> Result<()> {
        instructions::cancel_purchase(ctx)
    }
    pub fn deposit_liquidity(ctx: Context<DepositLiquidity>, amount: u64) -> Result<()> {
        instructions::deposit_liquidity(ctx, amount)
    }
    pub fn withdraw_liquidity(ctx: Context<WithdrawLiquidity>, amount: u64) -> Result<()> {
        instructions::withdraw_liquidity(ctx, amount)
    }
}
