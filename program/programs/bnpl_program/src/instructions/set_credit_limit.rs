use crate::{errors::BnplError, state::*};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct SetCreditLimit<'info> {
    pub admin: Signer<'info>,
    #[account(has_one = admin)]
    pub pool: Account<'info, PoolConfig>,
    #[account(mut, has_one = pool)]
    pub credit_account: Account<'info, CustomerCreditAccount>,
}

pub fn set_credit_limit(ctx: Context<SetCreditLimit>, limit: u64) -> Result<()> {
    // `has_one = admin` ensures only the pool administrator can alter limits.
    ctx.accounts.credit_account.limit = limit;
    require!(
        ctx.accounts.credit_account.used_amount <= limit,
        BnplError::LimitBelowOutstandingDebt
    );
    Ok(())
}