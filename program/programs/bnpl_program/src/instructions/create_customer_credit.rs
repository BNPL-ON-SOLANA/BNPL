use crate::{errors::BnplError, state::*, CREDIT_SEED};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct CreateCustomerCredit<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    #[account(init_if_needed, payer = customer, space = CustomerCreditAccount::SPACE, seeds = [CREDIT_SEED, customer.key().as_ref()], bump)]
    pub customer_credit: Account<'info, CustomerCreditAccount>,
    pub system_program: Program<'info, System>,
}

pub fn create_customer_credit(ctx: Context<CreateCustomerCredit>) -> Result<()> {
    let credit = &mut ctx.accounts.customer_credit;
    require!(credit.owner == Pubkey::default(), BnplError::CustomerAccountAlreadyExists);
    credit.owner = ctx.accounts.customer.key();
    credit.credit_limit = 0;
    credit.used_credit = 0;
    credit.overdue_count = 0;
    credit.bump = ctx.bumps.customer_credit;
    Ok(())
}
