use crate::{errors::BnplError, state::*, POOL_SEED};
use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{Mint, Token, TokenAccount},
};

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    // init_if_needed so a second call reaches the handler and fails with the named
    // PoolAlreadyInitialized error instead of a generic "account in use".
    #[account(init_if_needed, payer = admin, space = PoolConfig::SPACE, seeds = [POOL_SEED], bump)]
    pub pool_config: Account<'info, PoolConfig>,
    pub settlement_mint: Account<'info, Mint>,
    // The vault is the pool PDA's associated token account. init_if_needed (not init)
    // because anyone can create this ATA first; with plain `init` that would block
    // pool initialization forever. An existing ATA is still checked for mint + owner.
    #[account(
        init_if_needed,
        payer = admin,
        associated_token::mint = settlement_mint,
        associated_token::authority = pool_config,
        associated_token::token_program = token_program
    )]
    pub vault_token_account: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn initialize_pool(
    ctx: Context<InitializePool>,
    repayment_period_seconds: i64,
    minimum_liquidity_reserve: u64,
) -> Result<()> {
    let pool = &mut ctx.accounts.pool_config;
    require!(pool.admin == Pubkey::default(), BnplError::PoolAlreadyInitialized);
    require!(repayment_period_seconds > 0, BnplError::InvalidRepaymentPeriod);

    pool.admin = ctx.accounts.admin.key();
    pool.settlement_mint = ctx.accounts.settlement_mint.key();
    pool.vault_token_account = ctx.accounts.vault_token_account.key();
    pool.repayment_period_seconds = repayment_period_seconds;
    pool.minimum_liquidity_reserve = minimum_liquidity_reserve;
    pool.bump = ctx.bumps.pool_config;
    Ok(())
}