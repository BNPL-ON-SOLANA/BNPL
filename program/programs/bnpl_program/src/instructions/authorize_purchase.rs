use crate::{errors::BnplError, state::*, PURCHASE_SEED, VAULT_AUTHORITY_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct AuthorizePurchase<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    pub pool: Account<'info, PoolConfig>,
    #[account(mut, has_one = pool, constraint = credit_account.owner == customer.key() @ BnplError::Unauthorized)]
    pub credit_account: Account<'info, CustomerCreditAccount>,
    /// CHECK: Constrained to the configured PDA; it is the vault token authority.
    #[account(seeds = [VAULT_AUTHORITY_SEED, pool.key().as_ref()], bump = pool.vault_authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(mut, address = pool.vault, constraint = vault.mint == pool.settlement_mint @ BnplError::InvalidSettlementAccount)]
    pub vault: Account<'info, TokenAccount>,
    #[account(has_one = pool)]
    pub merchant: Account<'info, MerchantAccount>,
    #[account(mut, address = merchant.settlement_account @ BnplError::InvalidSettlementAccount)]
    pub merchant_destination: Account<'info, TokenAccount>,
    #[account(init, payer = customer, space = PurchaseRecord::SPACE, seeds = [PURCHASE_SEED, credit_account.key().as_ref(), &id.to_le_bytes()], bump)]
    pub purchase: Account<'info, PurchaseRecord>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn authorize_purchase(
    ctx: Context<AuthorizePurchase>,
    id: u64,
    amount: u64,
    term_seconds: i64,
) -> Result<()> {
    require!(amount > 0, BnplError::InvalidAmount);
    require!(term_seconds > 0, BnplError::InvalidDueDate);

    let credit = &mut ctx.accounts.credit_account;
    let new_used = credit
        .used_amount
        .checked_add(amount)
        .ok_or(BnplError::MathOverflow)?;
    require!(new_used <= credit.limit, BnplError::CreditLimitExceeded);

    let now = Clock::get()?.unix_timestamp;
    let due_date = now
        .checked_add(term_seconds)
        .ok_or(BnplError::MathOverflow)?;

    let pool_key = ctx.accounts.pool.key();
    let authority_seeds: &[&[u8]] = &[
        VAULT_AUTHORITY_SEED,
        pool_key.as_ref(),
        &[ctx.accounts.pool.vault_authority_bump],
    ];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.merchant_destination.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            &[authority_seeds],
        ),
        amount,
    )?;

    credit.used_amount = new_used;
    let purchase = &mut ctx.accounts.purchase;
    purchase.pool = pool_key;
    purchase.credit_account = credit.key();
    purchase.merchant = ctx.accounts.merchant.key();
    purchase.id = id;
    purchase.amount = amount;
    purchase.repaid_amount = 0;
    purchase.due_date = due_date;
    purchase.status = PURCHASE_ACTIVE;
    purchase.bump = ctx.bumps.purchase;
    Ok(())
}