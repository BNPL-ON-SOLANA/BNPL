use crate::{errors::BnplError, state::*, POOL_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

#[derive(Accounts)]
pub struct DepositLiquidity<'info> {
    pub provider: Signer<'info>,
    #[account(seeds = [POOL_SEED], bump = pool_config.bump)]
    pub pool_config: Account<'info, PoolConfig>,
    #[account(mut, address = pool_config.vault_token_account @ BnplError::InvalidTokenAccount)]
    pub vault_token_account: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = provider_token_account.mint == pool_config.settlement_mint @ BnplError::InvalidTokenAccount,
        constraint = provider_token_account.owner == provider.key() @ BnplError::InvalidTokenAccount
    )]
    pub provider_token_account: Account<'info, TokenAccount>,
    #[account(address = pool_config.settlement_mint @ BnplError::InvalidTokenAccount)]
    pub settlement_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

pub fn deposit_liquidity(ctx: Context<DepositLiquidity>, amount: u64) -> Result<()> {
    require!(amount > 0, BnplError::InvalidLiquidityAmount);
    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.provider_token_account.to_account_info(),
                mint: ctx.accounts.settlement_mint.to_account_info(),
                to: ctx.accounts.vault_token_account.to_account_info(),
                authority: ctx.accounts.provider.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.settlement_mint.decimals,
    )
}
