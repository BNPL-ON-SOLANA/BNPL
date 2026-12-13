# BNPL program

This Anchor program manages a shared settlement pool, customer credit accounts, merchant registration, purchases and repayments. The program source is under `programs/bnpl_program/src`.

## Instructions

| Instruction | Arguments | Caller | Purpose |
| --- | --- | --- | --- |
| `initialize_pool` | `repayment_period_seconds`, `minimum_liquidity_reserve` | Program upgrade authority | Creates the pool settings and its vault address. |
| `create_customer_credit` | None | Customer | Creates the customer's credit account. |
| `set_credit_limit` | `new_limit` | Pool administrator | Sets the customer's credit limit. |
| `register_merchant` | None | Merchant | Registers the merchant as inactive. |
| `set_merchant_active` | `active` | Pool administrator | Activates or deactivates a registered merchant. |
| `deposit_liquidity` | `amount` | Token holder | Transfers settlement tokens into the vault. |
| `withdraw_liquidity` | `amount` | Pool administrator | Withdraws tokens that exceed the minimum reserve. |
| `authorize_purchase` | `amount`, `purchase_id` | Customer | Checks credit and merchant status, records debt and pays the merchant from the vault. |
| `repay_purchase` | `amount`, `purchase_id` | Customer who owns the purchase | Repays debt into the vault and releases used credit. |
| `mark_overdue` | `purchase_id` | Any caller after the due time | Marks unpaid debt overdue and blocks new borrowing until full repayment. |

## PDA seeds

| Account | Seeds |
| --- | --- |
| PoolConfig | `pool` |
| CustomerCreditAccount | `credit`, customer public key |
| MerchantAccount | `merchant`, merchant public key |
| PurchaseRecord | `purchase`, customer public key, sixteen byte purchase identifier |
| ProgramData | Program public key under the upgradeable loader |

The vault is the associated token address for the pool config PDA, the token program and the settlement mint.

## Account sizes

| Account | Allocated bytes |
| --- | --- |
| PoolConfig | 121 |
| CustomerCreditAccount | 61 |
| MerchantAccount | 42 |
| PurchaseRecord | 130 |

These sizes include the eight byte Anchor account discriminator. The customer account includes a four byte overdue count.

## Program errors

| Code | Error |
| --- | --- |
| 6000 | PoolAlreadyInitialized |
| 6001 | InvalidRepaymentPeriod |
| 6002 | CustomerAccountAlreadyExists |
| 6003 | UnauthorizedCreditLimitUpdate |
| 6004 | CreditLimitBelowUsedCredit |
| 6005 | MerchantAccountAlreadyExists |
| 6006 | InvalidLiquidityAmount |
| 6007 | UnauthorizedLiquidityWithdrawal |
| 6008 | InsufficientWithdrawableLiquidity |
| 6009 | InvalidTokenAccount |
| 6010 | InvalidPurchaseAmount |
| 6011 | WrongCustomer |
| 6012 | MerchantNotRegistered |
| 6013 | CreditLimitExceeded |
| 6014 | InsufficientVaultLiquidity |
| 6015 | InvalidSettlementAccount |
| 6016 | DuplicatePurchase |
| 6017 | WrongRepayer |
| 6018 | InvalidRepaymentAmount |
| 6019 | RepaymentExceedsDebt |
| 6020 | InvalidCustomerTokenAccount |
| 6021 | MathOverflow |
| 6022 | UnauthorizedMerchantUpdate |
| 6023 | CustomerHasOverduePurchase |
| 6024 | PurchaseNotOutstanding |
| 6025 | PurchaseNotOverdue |
| 6026 | UnauthorizedPoolInitialization |

## Test commands

Run `npm run ci:test` for the program TypeScript check and LiteSVM tests. Run `npm test` to build the Anchor program before the same checks. Run `cargo test --test brute` for all tests in the Rust brute target. The text filter form `cargo test brute` matches no test names in this repository.

The Anchor CLI version is set in `Anchor.toml`. Use the matching toolchain installed by the project workflow.
