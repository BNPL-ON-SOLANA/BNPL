use crate::{errors::BnplError, state::*, VAULT_AUTHORITY_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

#[derive(Accounts)]
pub struct WithdrawLiquidity<'info> {
    pub admin: Signer<'info>,
    #[account(has_one = admin)]
    pub pool: Account<'info, PoolConfig>,
    /// CHECK: Constrained to the pool's vault authority PDA.
    #[account(seeds = [VAULT_AUTHORITY_SEED, pool.key().as_ref()], bump = pool.vault_authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, constraint = destination.mint == pool.settlement_mint @ BnplError::InvalidSettlementAccount)]
    pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn withdraw_liquidity(ctx: Context<WithdrawLiquidity>, amount: u64) -> Result<()> {
    require!(amount > 0, BnplError::InvalidAmount);
    let pool_key = ctx.accounts.pool.key();
    let authority_seeds: &[&[u8]] = &[
        VAULT_AUTHORITY_SEED,
        pool_key.as_ref(),
        &[ctx.accounts.pool.vault_authority_bump],
    ];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            &[authority_seeds],
        ),
        amount,
    )
}