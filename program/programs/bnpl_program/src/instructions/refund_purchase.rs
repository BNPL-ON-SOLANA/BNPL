use crate::{errors::BnplError, state::*};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

#[derive(Accounts)]
pub struct RefundPurchase<'info> {
    #[account(mut)]
    pub merchant_authority: Signer<'info>,
    pub pool: Account<'info, PoolConfig>,
    #[account(mut, has_one = pool)]
    pub credit_account: Account<'info, CustomerCreditAccount>,
    #[account(mut, has_one = pool, constraint = purchase.credit_account == credit_account.key() @ BnplError::PurchaseCreditMismatch, constraint = purchase.merchant == merchant.key() @ BnplError::Unauthorized)]
    pub purchase: Account<'info, PurchaseRecord>,
    #[account(has_one = pool, constraint = merchant.authority == merchant_authority.key() @ BnplError::Unauthorized)]
    pub merchant: Account<'info, MerchantAccount>,
    #[account(mut, address = merchant.settlement_account @ BnplError::InvalidSettlementAccount)]
    pub merchant_source: Account<'info, TokenAccount>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn refund_purchase(ctx: Context<RefundPurchase>, amount: u64) -> Result<()> {
    require!(amount > 0, BnplError::InvalidAmount);
    refund(ctx, amount)
}

pub fn cancel_purchase(ctx: Context<RefundPurchase>) -> Result<()> {
    let amount = ctx.accounts.purchase.outstanding()?;
    require!(amount > 0, BnplError::PurchaseNotActive);
    refund(ctx, amount)
}

fn refund(ctx: Context<RefundPurchase>, amount: u64) -> Result<()> {
    let purchase = &mut ctx.accounts.purchase;
    require!(
        purchase.status == PURCHASE_ACTIVE,
        BnplError::PurchaseNotActive
    );
    let outstanding = purchase.outstanding()?;
    require!(amount <= outstanding, BnplError::RefundExceedsDebt);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.merchant_source.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.merchant_authority.to_account_info(),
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
        purchase.status = PURCHASE_REFUNDED;
    }
    Ok(())
}