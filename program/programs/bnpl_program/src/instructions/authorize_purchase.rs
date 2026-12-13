use crate::{errors::BnplError, state::*, CREDIT_SEED, MERCHANT_SEED, POOL_SEED, PURCHASE_SEED};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

#[derive(Accounts)]
#[instruction(amount: u64, purchase_id: [u8; 16])]
pub struct AuthorizePurchase<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    #[account(seeds = [POOL_SEED], bump = pool_config.bump)]
    pub pool_config: Account<'info, PoolConfig>,
    #[account(
        mut,
        seeds = [CREDIT_SEED, customer.key().as_ref()],
        bump = customer_credit.bump,
        constraint = customer_credit.owner == customer.key() @ BnplError::WrongCustomer
    )]
    pub customer_credit: Account<'info, CustomerCreditAccount>,
    /// CHECK: Merchant wallet; its identity is enforced through the merchant PDA below.
    pub merchant: UncheckedAccount<'info>,
    /// CHECK: Seeds are enforced here and the data is deserialised by hand in the handler,
    /// so an unregistered merchant is refused with MerchantNotRegistered (REQ-28).
    #[account(seeds = [MERCHANT_SEED, merchant.key().as_ref()], bump)]
    pub merchant_account: UncheckedAccount<'info>,
    // init_if_needed so a reused purchase id reaches the handler and fails with the
    // named DuplicatePurchase error (REQ-41).
    #[account(
        init_if_needed,
        payer = customer,
        space = PurchaseRecord::SPACE,
        seeds = [PURCHASE_SEED, customer.key().as_ref(), purchase_id.as_ref()],
        bump
    )]
    pub purchase_record: Account<'info, PurchaseRecord>,
    #[account(mut, address = pool_config.vault_token_account @ BnplError::InvalidTokenAccount)]
    pub vault_token_account: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = merchant_token_account.mint == pool_config.settlement_mint @ BnplError::InvalidSettlementAccount,
        constraint = merchant_token_account.owner == merchant.key() @ BnplError::InvalidSettlementAccount
    )]
    pub merchant_token_account: Account<'info, TokenAccount>,
    #[account(address = pool_config.settlement_mint @ BnplError::InvalidTokenAccount)]
    pub settlement_mint: Account<'info, Mint>,
    pub clock: Sysvar<'info, Clock>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
}

fn require_active_merchant(info: &AccountInfo, wallet: &Pubkey) -> Result<()> {
    require!(
        info.owner == &crate::ID && info.data_len() > 0,
        BnplError::MerchantNotRegistered
    );
    let data = info.try_borrow_data()?;
    let merchant = MerchantAccount::try_deserialize(&mut &data[..])
        .map_err(|_| error!(BnplError::MerchantNotRegistered))?;
    require!(
        merchant.owner == *wallet && merchant.active,
        BnplError::MerchantNotRegistered
    );
    Ok(())
}

pub fn authorize_purchase(
    ctx: Context<AuthorizePurchase>,
    amount: u64,
    purchase_id: [u8; 16],
) -> Result<()> {
    require!(amount > 0, BnplError::InvalidPurchaseAmount);
    require!(
        ctx.accounts.purchase_record.customer == Pubkey::default(),
        BnplError::DuplicatePurchase
    );
    // Due-date enforcement: a customer with an overdue purchase cannot borrow more.
    require!(
        ctx.accounts.customer_credit.overdue_count == 0,
        BnplError::CustomerHasOverduePurchase
    );
    require_active_merchant(
        &ctx.accounts.merchant_account.to_account_info(),
        &ctx.accounts.merchant.key(),
    )?;

    let credit = &mut ctx.accounts.customer_credit;
    let available = credit
        .credit_limit
        .checked_sub(credit.used_credit)
        .ok_or(BnplError::MathOverflow)?;
    require!(amount <= available, BnplError::CreditLimitExceeded);
    require!(
        amount <= ctx.accounts.vault_token_account.amount,
        BnplError::InsufficientVaultLiquidity
    );

    let due_at = ctx
        .accounts
        .clock
        .unix_timestamp
        .checked_add(ctx.accounts.pool_config.repayment_period_seconds)
        .ok_or(BnplError::MathOverflow)?;

    credit.used_credit = credit
        .used_credit
        .checked_add(amount)
        .ok_or(BnplError::MathOverflow)?;

    let purchase = &mut ctx.accounts.purchase_record;
    purchase.customer = ctx.accounts.customer.key();
    purchase.merchant = ctx.accounts.merchant.key();
    purchase.purchase_id = purchase_id;
    purchase.original_amount = amount;
    purchase.outstanding_debt = amount;
    purchase.amount_repaid = 0;
    purchase.due_at = due_at;
    purchase.status = PurchaseStatus::Outstanding;
    purchase.bump = ctx.bumps.purchase_record;

    // Same transaction as the state changes above: if this transfer fails, they roll back.
    let bump = [ctx.accounts.pool_config.bump];
    let signer_seeds: &[&[u8]] = &[POOL_SEED, &bump];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault_token_account.to_account_info(),
                mint: ctx.accounts.settlement_mint.to_account_info(),
                to: ctx.accounts.merchant_token_account.to_account_info(),
                authority: ctx.accounts.pool_config.to_account_info(),
            },
            &[signer_seeds],
        ),
        amount,
        ctx.accounts.settlement_mint.decimals,
    )
}
