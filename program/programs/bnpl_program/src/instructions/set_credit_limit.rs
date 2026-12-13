use crate::{errors::BnplError, state::*, CREDIT_SEED, POOL_SEED};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct SetCreditLimit<'info> {
    pub admin: Signer<'info>,
    #[account(
        seeds = [POOL_SEED],
        bump = pool_config.bump,
        constraint = pool_config.admin == admin.key() @ BnplError::UnauthorizedCreditLimitUpdate
    )]
    pub pool_config: Account<'info, PoolConfig>,
    /// CHECK: Read-only wallet address, only used to derive the credit account PDA.
    pub customer: UncheckedAccount<'info>,
    #[account(mut, seeds = [CREDIT_SEED, customer.key().as_ref()], bump = customer_credit.bump)]
    pub customer_credit: Account<'info, CustomerCreditAccount>,
}

pub fn set_credit_limit(ctx: Context<SetCreditLimit>, new_limit: u64) -> Result<()> {
    let credit = &mut ctx.accounts.customer_credit;
    require!(new_limit >= credit.used_credit, BnplError::CreditLimitBelowUsedCredit);
    credit.credit_limit = new_limit;
    Ok(())
}
