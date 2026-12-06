use crate::{errors::BnplError, state::*};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

#[derive(Accounts)]
pub struct Repay<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    pub pool: Account<'info, PoolConfig>,
    #[account(mut, has_one = pool, constraint = credit_account.owner == customer.key() @ BnplError::Unauthorized)]
    pub credit_account: Account<'info, CustomerCreditAccount>,
    #[account(mut, has_one = pool, constraint = purchase.credit_account == credit_account.key() @ BnplError::PurchaseCreditMismatch)]
    pub purchase: Account<'info, PurchaseRecord>,
    #[account(mut, constraint = customer_source.mint == pool.settlement_mint @ BnplError::InvalidSettlementAccount, constraint = customer_source.owner == customer.key() @ BnplError::InvalidSettlementAccount)]
    pub customer_source: Account<'info, TokenAccount>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
    require!(amount > 0, BnplError::InvalidAmount);
    let purchase = &mut ctx.accounts.purchase;
    require!(
        purchase.status == PURCHASE_ACTIVE,
        BnplError::PurchaseNotActive
    );
    let outstanding = purchase.outstanding()?;
    require!(amount <= outstanding, BnplError::RepaymentExceedsDebt);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.customer_source.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.customer.to_account_info(),
            },
        ),
        amount,
    )?;

    purchase.repaid_amount = purchase
        .repaid_amount
        .checked_add(amount)
        .ok_or(BnplError::MathOverflow)?;
    ctx.accounts.credit_account.used_amount = ctx
        .accounts
        .credit_account
        .used_amount
        .checked_sub(amount)
        .ok_or(BnplError::MathOverflow)?;
    if purchase.repaid_amount == purchase.amount {
        purchase.status = PURCHASE_SETTLED;
    }
    Ok(())
}