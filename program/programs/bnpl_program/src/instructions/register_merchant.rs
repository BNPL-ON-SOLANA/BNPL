use crate::{errors::BnplError, state::*, MERCHANT_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{TokenAccount};

#[derive(Accounts)]
pub struct RegisterMerchant<'info> {
    #[account(mut)]
    pub merchant_authority: Signer<'info>,
    pub pool: Account<'info, PoolConfig>,
    #[account(constraint = settlement_account.mint == pool.settlement_mint @ BnplError::InvalidSettlementAccount, constraint = settlement_account.owner == merchant_authority.key() @ BnplError::InvalidSettlementAccount)]
    pub settlement_account: Account<'info, TokenAccount>,
    #[account(init, payer = merchant_authority, space = MerchantAccount::SPACE, seeds = [MERCHANT_SEED, pool.key().as_ref(), merchant_authority.key().as_ref()], bump)]
    pub merchant: Account<'info, MerchantAccount>,
    pub system_program: Program<'info, System>,
}

pub fn register_merchant(ctx: Context<RegisterMerchant>) -> Result<()> {
    let merchant = &mut ctx.accounts.merchant;
    merchant.pool = ctx.accounts.pool.key();
    merchant.authority = ctx.accounts.merchant_authority.key();
    merchant.settlement_account = ctx.accounts.settlement_account.key();
    merchant.bump = ctx.bumps.merchant;
    Ok(())
}