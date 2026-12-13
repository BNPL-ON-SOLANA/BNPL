use anchor_lang::prelude::*;

#[error_code]
pub enum BnplError {
    #[msg("The pool has already been initialized")]
    PoolAlreadyInitialized,
    #[msg("Repayment period must be greater than zero")]
    InvalidRepaymentPeriod,
    #[msg("This customer already has a credit account")]
    CustomerAccountAlreadyExists,
    #[msg("Only the pool administrator can change credit limits")]
    UnauthorizedCreditLimitUpdate,
    #[msg("New credit limit is below the customer's used credit")]
    CreditLimitBelowUsedCredit,
    #[msg("This merchant is already registered")]
    MerchantAccountAlreadyExists,
    #[msg("Liquidity amount must be greater than zero")]
    InvalidLiquidityAmount,
    #[msg("Only the pool administrator can withdraw liquidity")]
    UnauthorizedLiquidityWithdrawal,
    #[msg("Withdrawal exceeds the vault balance after the minimum liquidity reserve")]
    InsufficientWithdrawableLiquidity,
    #[msg("Token account has the wrong mint or owner")]
    InvalidTokenAccount,
    #[msg("Purchase amount must be greater than zero")]
    InvalidPurchaseAmount,
    #[msg("Signer does not own this credit account")]
    WrongCustomer,
    #[msg("Merchant is not registered or is inactive")]
    MerchantNotRegistered,
    #[msg("Purchase exceeds available credit")]
    CreditLimitExceeded,
    #[msg("The vault cannot cover this purchase")]
    InsufficientVaultLiquidity,
    #[msg("Merchant token account has the wrong mint or owner")]
    InvalidSettlementAccount,
    #[msg("This purchase identifier has already been used")]
    DuplicatePurchase,
    #[msg("Signer is not the recorded purchase owner")]
    WrongRepayer,
    #[msg("Repayment amount must be greater than zero")]
    InvalidRepaymentAmount,
    #[msg("Repayment exceeds the outstanding debt")]
    RepaymentExceedsDebt,
    #[msg("Customer token account has the wrong mint or owner")]
    InvalidCustomerTokenAccount,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
    #[msg("Only the pool administrator can activate or deactivate merchants")]
    UnauthorizedMerchantUpdate,
    #[msg("Customer has an overdue purchase and cannot make new purchases")]
    CustomerHasOverduePurchase,
    #[msg("Purchase is not outstanding")]
    PurchaseNotOutstanding,
    #[msg("Purchase is not past its due date")]
    PurchaseNotOverdue,
    #[msg("Only the program upgrade authority can initialize the pool")]
    UnauthorizedPoolInitialization,
}
