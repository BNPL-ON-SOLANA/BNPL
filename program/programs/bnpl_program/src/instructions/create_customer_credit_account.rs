use crate::{state::*, CREDIT_SEED};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct CreateCustomerCreditAccount<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    pub pool: Account<'info, PoolConfig>,
    #[account(init, payer = customer, space = CustomerCreditAccount::SPACE, seeds = [CREDIT_SEED, pool.key().as_ref(), customer.key().as_ref()], bump)]
    pub credit_account: Account<'info, CustomerCreditAccount>,
    pub system_program: Program<'info, System>,
}

pub fn create_customer_credit_account(ctx: Context<CreateCustomerCreditAccount>) -> Result<()> {
    let credit = &mut ctx.accounts.credit_account;
    credit.pool = ctx.accounts.pool.key();
    credit.owner = ctx.accounts.customer.key();
    credit.limit = 0;
    credit.used_amount = 0;
    credit.bump = ctx.bumps.credit_account;
    Ok(())
}