use anchor_lang::prelude::*;

#[error_code]
pub enum BnplError {
    #[msg("Only the authorized account may perform this action")]
    Unauthorized,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("Credit limit would be exceeded")]
    CreditLimitExceeded,
    #[msg("Credit limit cannot be below outstanding debt")]
    LimitBelowOutstandingDebt,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
    #[msg("Purchase is not active")]
    PurchaseNotActive,
    #[msg("Repayment exceeds the outstanding debt")]
    RepaymentExceedsDebt,
    #[msg("Refund exceeds the outstanding debt")]
    RefundExceedsDebt,
    #[msg("Token account does not match the pool settlement token requirements")]
    InvalidSettlementAccount,
    #[msg("Purchase is not associated with this credit account")]
    PurchaseCreditMismatch,
    #[msg("Purchase due date must be in the future")]
    InvalidDueDate,
}
