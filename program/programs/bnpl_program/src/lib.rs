use anchor_lang::prelude::*;

mod errors;
mod instructions;
mod state;

use instructions::*;

declare_id!("4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM");

pub const POOL_SEED: &[u8] = b"pool";
pub const CREDIT_SEED: &[u8] = b"credit";
pub const MERCHANT_SEED: &[u8] = b"merchant";
pub const PURCHASE_SEED: &[u8] = b"purchase";
/// Upgradeable BPF loader. Used to pin the ProgramData PDA in `initialize_pool`.
pub const BPF_LOADER_UPGRADEABLE_ID: Pubkey =
    pubkey!("BPFLoaderUpgradeab1e11111111111111111111111");

#[program]
pub mod bnpl_program {
    use super::*;

    pub fn initialize_pool(
        ctx: Context<InitializePool>,
        repayment_period_seconds: i64,
        minimum_liquidity_reserve: u64,
    ) -> Result<()> {
        instructions::initialize_pool(ctx, repayment_period_seconds, minimum_liquidity_reserve)
    }
    pub fn create_customer_credit(ctx: Context<CreateCustomerCredit>) -> Result<()> {
        instructions::create_customer_credit(ctx)
    }
    pub fn set_credit_limit(ctx: Context<SetCreditLimit>, new_limit: u64) -> Result<()> {
        instructions::set_credit_limit(ctx, new_limit)
    }
    pub fn register_merchant(ctx: Context<RegisterMerchant>) -> Result<()> {
        instructions::register_merchant(ctx)
    }
    pub fn set_merchant_active(ctx: Context<SetMerchantActive>, active: bool) -> Result<()> {
        instructions::set_merchant_active(ctx, active)
    }
    pub fn deposit_liquidity(ctx: Context<DepositLiquidity>, amount: u64) -> Result<()> {
        instructions::deposit_liquidity(ctx, amount)
    }
    pub fn withdraw_liquidity(ctx: Context<WithdrawLiquidity>, amount: u64) -> Result<()> {
        instructions::withdraw_liquidity(ctx, amount)
    }
    pub fn authorize_purchase(
        ctx: Context<AuthorizePurchase>,
        amount: u64,
        purchase_id: [u8; 16],
    ) -> Result<()> {
        instructions::authorize_purchase(ctx, amount, purchase_id)
    }
    pub fn repay_purchase(
        ctx: Context<RepayPurchase>,
        amount: u64,
        purchase_id: [u8; 16],
    ) -> Result<()> {
        instructions::repay_purchase(ctx, amount, purchase_id)
    }
    pub fn mark_overdue(ctx: Context<MarkOverdue>, purchase_id: [u8; 16]) -> Result<()> {
        instructions::mark_overdue(ctx, purchase_id)
    }
}
