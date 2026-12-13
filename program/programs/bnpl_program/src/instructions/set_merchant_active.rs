use crate::{errors::BnplError, state::*, MERCHANT_SEED, POOL_SEED};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct SetMerchantActive<'info> {
    pub admin: Signer<'info>,
    #[account(
        seeds = [POOL_SEED],
        bump = pool_config.bump,
        constraint = pool_config.admin == admin.key() @ BnplError::UnauthorizedMerchantUpdate
    )]
    pub pool_config: Account<'info, PoolConfig>,
    /// CHECK: Read-only merchant wallet, only used to derive the merchant PDA.
    pub merchant: UncheckedAccount<'info>,
    #[account(mut, seeds = [MERCHANT_SEED, merchant.key().as_ref()], bump = merchant_account.bump)]
    pub merchant_account: Account<'info, MerchantAccount>,
}

pub fn set_merchant_active(ctx: Context<SetMerchantActive>, active: bool) -> Result<()> {
    ctx.accounts.merchant_account.active = active;
    Ok(())
}
