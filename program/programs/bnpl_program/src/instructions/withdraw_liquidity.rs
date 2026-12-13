use crate::{errors::BnplError, state::*, POOL_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

#[derive(Accounts)]
pub struct WithdrawLiquidity<'info> {
    pub admin: Signer<'info>,
    #[account(
        seeds = [POOL_SEED],
        bump = pool_config.bump,
        constraint = pool_config.admin == admin.key() @ BnplError::UnauthorizedLiquidityWithdrawal
    )]
    pub pool_config: Account<'info, PoolConfig>,
    #[account(mut, address = pool_config.vault_token_account @ BnplError::InvalidTokenAccount)]
    pub vault_token_account: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = recipient_token_account.mint == pool_config.settlement_mint @ BnplError::InvalidTokenAccount,
        constraint = recipient_token_account.owner == admin.key() @ BnplError::InvalidTokenAccount
    )]
    pub recipient_token_account: Account<'info, TokenAccount>,
    #[account(address = pool_config.settlement_mint @ BnplError::InvalidTokenAccount)]
    pub settlement_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

/// withdrawable_balance = vault_token_balance - minimum_liquidity_reserve (floored at 0).
pub fn withdraw_liquidity(ctx: Context<WithdrawLiquidity>, amount: u64) -> Result<()> {
    require!(amount > 0, BnplError::InvalidLiquidityAmount);
    let withdrawable = ctx
        .accounts
        .vault_token_account
        .amount
        .saturating_sub(ctx.accounts.pool_config.minimum_liquidity_reserve);
    require!(amount <= withdrawable, BnplError::InsufficientWithdrawableLiquidity);

    let bump = [ctx.accounts.pool_config.bump];
    let signer_seeds: &[&[u8]] = &[POOL_SEED, &bump];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault_token_account.to_account_info(),
                mint: ctx.accounts.settlement_mint.to_account_info(),
                to: ctx.accounts.recipient_token_account.to_account_info(),
                authority: ctx.accounts.pool_config.to_account_info(),
            },
            &[signer_seeds],
        ),
        amount,
        ctx.accounts.settlement_mint.decimals,
    )
}
