use crate::{errors::BnplError, state::*, CREDIT_SEED, POOL_SEED, PURCHASE_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

#[derive(Accounts)]
#[instruction(amount: u64, purchase_id: [u8; 16])]
pub struct RepayPurchase<'info> {
    pub customer: Signer<'info>,
    #[account(seeds = [POOL_SEED], bump = pool_config.bump)]
    pub pool_config: Account<'info, PoolConfig>,
    #[account(mut, seeds = [CREDIT_SEED, customer.key().as_ref()], bump = customer_credit.bump)]
    pub customer_credit: Account<'info, CustomerCreditAccount>,
    #[account(
        mut,
        seeds = [PURCHASE_SEED, customer.key().as_ref(), purchase_id.as_ref()],
        bump = purchase_record.bump,
        constraint = purchase_record.customer == customer.key() @ BnplError::WrongRepayer
    )]
    pub purchase_record: Account<'info, PurchaseRecord>,
    #[account(
        mut,
        constraint = customer_token_account.mint == pool_config.settlement_mint @ BnplError::InvalidCustomerTokenAccount,
        constraint = customer_token_account.owner == customer.key() @ BnplError::InvalidCustomerTokenAccount
    )]
    pub customer_token_account: Account<'info, TokenAccount>,
    #[account(mut, address = pool_config.vault_token_account @ BnplError::InvalidTokenAccount)]
    pub vault_token_account: Account<'info, TokenAccount>,
    #[account(address = pool_config.settlement_mint @ BnplError::InvalidTokenAccount)]
    pub settlement_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

/// Repayment is always allowed, including after the due date: blocking it would
/// trap the debt. Overdue purchases only restrict *new* borrowing.
pub fn repay_purchase(
    ctx: Context<RepayPurchase>,
    amount: u64,
    _purchase_id: [u8; 16],
) -> Result<()> {
    require!(amount > 0, BnplError::InvalidRepaymentAmount);
    let purchase = &mut ctx.accounts.purchase_record;
    require!(amount <= purchase.outstanding_debt, BnplError::RepaymentExceedsDebt);

    purchase.outstanding_debt = purchase
        .outstanding_debt
        .checked_sub(amount)
        .ok_or(BnplError::MathOverflow)?;
    purchase.amount_repaid = purchase
        .amount_repaid
        .checked_add(amount)
        .ok_or(BnplError::MathOverflow)?;

    let credit = &mut ctx.accounts.customer_credit;
    credit.used_credit = credit
        .used_credit
        .checked_sub(amount)
        .ok_or(BnplError::MathOverflow)?;

    if purchase.outstanding_debt == 0 {
        if purchase.status == PurchaseStatus::Overdue {
            credit.overdue_count = credit
                .overdue_count
                .checked_sub(1)
                .ok_or(BnplError::MathOverflow)?;
        }
        purchase.status = PurchaseStatus::Repaid;
    }

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.customer_token_account.to_account_info(),
                mint: ctx.accounts.settlement_mint.to_account_info(),
                to: ctx.accounts.vault_token_account.to_account_info(),
                authority: ctx.accounts.customer.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.settlement_mint.decimals,
    )
}
