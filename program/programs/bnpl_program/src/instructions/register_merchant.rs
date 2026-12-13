use crate::{errors::BnplError, state::*, MERCHANT_SEED};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct RegisterMerchant<'info> {
    #[account(mut)]
    pub merchant: Signer<'info>,
    #[account(init_if_needed, payer = merchant, space = MerchantAccount::SPACE, seeds = [MERCHANT_SEED, merchant.key().as_ref()], bump)]
    pub merchant_account: Account<'info, MerchantAccount>,
    pub system_program: Program<'info, System>,
}

pub fn register_merchant(ctx: Context<RegisterMerchant>) -> Result<()> {
    let m = &mut ctx.accounts.merchant_account;
    require!(m.owner == Pubkey::default(), BnplError::MerchantAccountAlreadyExists);
    m.owner = ctx.accounts.merchant.key();
    m.active = false;
    m.bump = ctx.bumps.merchant_account;
    Ok(())
}
