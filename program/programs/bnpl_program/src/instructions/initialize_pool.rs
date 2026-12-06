use crate::{state::*, POOL_SEED, VAULT_AUTHORITY_SEED, VAULT_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub settlement_mint: Account<'info, Mint>,
    #[account(init, payer = admin, space = PoolConfig::SPACE, seeds = [POOL_SEED, admin.key().as_ref()], bump)]
    pub pool: Account<'info, PoolConfig>,
    /// CHECK: This PDA only signs token transfers for the pool vault.
    #[account(seeds = [VAULT_AUTHORITY_SEED, pool.key().as_ref()], bump)]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(init, payer = admin, seeds = [VAULT_SEED, pool.key().as_ref()], bump, token::mint = settlement_mint, token::authority = vault_authority)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn initialize_pool(ctx: Context<InitializePool>) -> Result<()> {
    let pool = &mut ctx.accounts.pool;
    pool.admin = ctx.accounts.admin.key();
    pool.settlement_mint = ctx.accounts.settlement_mint.key();
    pool.vault = ctx.accounts.vault.key();
    pool.pool_bump = ctx.bumps.pool;
    pool.vault_authority_bump = ctx.bumps.vault_authority;
    pool.vault_bump = ctx.bumps.vault;
    Ok(())
}