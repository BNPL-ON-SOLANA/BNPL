use crate::{errors::BnplError, state::*, CREDIT_SEED, PURCHASE_SEED};
use anchor_lang::prelude::*;

#[derive(Accounts)]
#[instruction(purchase_id: [u8; 16])]
pub struct MarkOverdue<'info> {
    /// Anyone may call this (a keeper, the backend, the admin); the program checks the clock.
    pub caller: Signer<'info>,
    /// CHECK: Read-only customer wallet, only used to derive the PDAs below.
    pub customer: UncheckedAccount<'info>,
    #[account(mut, seeds = [CREDIT_SEED, customer.key().as_ref()], bump = customer_credit.bump)]
    pub customer_credit: Account<'info, CustomerCreditAccount>,
    #[account(
        mut,
        seeds = [PURCHASE_SEED, customer.key().as_ref(), purchase_id.as_ref()],
        bump = purchase_record.bump
    )]
    pub purchase_record: Account<'info, PurchaseRecord>,
    pub clock: Sysvar<'info, Clock>,
}

/// Flags an unpaid purchase whose due date has passed. While a customer has any flagged
/// purchase they cannot authorize new ones; the flag clears when that purchase is repaid
/// in full. A purchase is due on `due_at` and overdue strictly after it.
pub fn mark_overdue(ctx: Context<MarkOverdue>, _purchase_id: [u8; 16]) -> Result<()> {
    let purchase = &mut ctx.accounts.purchase_record;
    require!(
        purchase.status == PurchaseStatus::Outstanding && purchase.outstanding_debt > 0,
        BnplError::PurchaseNotOutstanding
    );
    require!(
        ctx.accounts.clock.unix_timestamp > purchase.due_at,
        BnplError::PurchaseNotOverdue
    );
    purchase.status = PurchaseStatus::Overdue;
    let credit = &mut ctx.accounts.customer_credit;
    credit.overdue_count = credit
        .overdue_count
        .checked_add(1)
        .ok_or(BnplError::MathOverflow)?;
    Ok(())
}
