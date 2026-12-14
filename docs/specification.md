# BNPL on Solana Pay specification

## Status

This document records the behavior implemented by the program, backend and app. It is an implementation reference, not a record of separate team approval for future product requirements.

## Purpose

The system lets a customer pay a registered merchant from a shared settlement pool and repay that pool later. The program records credit limits, used credit, purchase debt and repayment state on Solana.

The backend assists checkout and account display. Its credit check is advisory. The on chain program is authoritative and checks the account state again when it processes a purchase.

## Participants

| Participant | Responsibility |
| --- | --- |
| Customer | Uses a wallet, accepts a purchase transaction and repays debt |
| Merchant | Registers a wallet and receives settlement tokens when active |
| Pool administrator | Sets credit limits, controls merchant status and withdraws available liquidity |
| Program upgrade authority | Initializes the pool |
| Frontend | Prepares checkout links, requests unsigned transactions and displays account data |
| Backend | Returns merchant metadata, checks purchase eligibility, builds unsigned transactions and tracks pending orders |
| Solana program | Enforces purchase, repayment, authority and account rules |

## On chain accounts

All account sizes below include the eight byte Anchor discriminator.

| Account | PDA seeds | Stored values | Allocated bytes |
| --- | --- | --- | --- |
| PoolConfig | `pool` | Administrator, settlement mint, vault address, repayment period, minimum liquidity reserve and bump | 121 |
| CustomerCreditAccount | `credit`, customer public key | Owner, credit limit, used credit, overdue count and bump | 61 |
| MerchantAccount | `merchant`, merchant public key | Owner, active status and bump | 42 |
| PurchaseRecord | `purchase`, customer public key, sixteen byte purchase identifier | Customer, merchant, identifier, original amount, outstanding debt, amount repaid, due time, status and bump | 122 |

The vault is the associated token account for the pool config PDA and settlement mint.

## Instructions

| Instruction | Arguments | Required caller |
| --- | --- | --- |
| `initialize_pool` | `repayment_period_seconds`, `minimum_liquidity_reserve` | Program upgrade authority |
| `create_customer_credit` | None | Customer creating their own account |
| `set_credit_limit` | `new_limit` | Pool administrator |
| `register_merchant` | None | Merchant registering its own wallet |
| `set_merchant_active` | `active` | Pool administrator |
| `deposit_liquidity` | `amount` | Token holder depositing settlement tokens |
| `withdraw_liquidity` | `amount` | Pool administrator |
| `authorize_purchase` | `amount`, `purchase_id` | Customer |
| `repay_purchase` | `amount`, `purchase_id` | Customer who owns the purchase |
| `mark_overdue` | `purchase_id` | Any caller after the due time |

## Purchase rules

1. A purchase amount must be positive and no greater than the customer's credit limit less their used credit.
2. The customer must have a credit account and must not have a nonzero overdue count.
3. The merchant must be registered and active.
4. The vault must hold at least the purchase amount. A purchase may draw the vault below `minimum_liquidity_reserve`.
5. The program records the debt and transfers settlement tokens from the vault to the merchant in the same transaction. A failed transfer rolls back the state changes.
6. A purchase identifier cannot be reused for the same customer.
7. The due time is the transaction time plus the pool repayment period.
8. A purchase becomes overdue only after its due time and after a caller invokes `mark_overdue`.
9. The reserve limits administrator withdrawals only. The administrator may withdraw no more than the vault balance above the reserve.
10. Partial repayment reduces outstanding debt and used credit. Full repayment sets the purchase status to `Repaid`. Full repayment of an overdue purchase also reduces the customer's overdue count.
11. Repayment remains allowed for an overdue purchase.

## Purchase states

```mermaid
stateDiagram-v2
  [*] --> Outstanding: Purchase authorized
  Outstanding --> Repaid: Fully repaid
  Outstanding --> Overdue: Flagged after due time
  Overdue --> Repaid: Fully repaid
```

An outstanding purchase remains outstanding during partial repayment. The program does not automatically flag a purchase when its due time passes.

## Backend interface

The backend exposes health, Solana Pay metadata and transaction request, purchase confirmation, customer credit and history, and credit account setup routes. The complete request and response shapes are in the [API contract](api-contract.md).

The pay routes allow wallet origins because they return merchant labels or unsigned transactions. Purchase, customer and setup routes use the configured frontend origin, with localhost allowed during development. The backend does not hold a customer signing key.

## Deployment and configuration

The app requires an HTTPS backend URL to create a wallet actionable Solana Pay transaction request. A public HTTPS backend deployment is still required for wallets outside the local development environment.

The repository includes devnet program and pool addresses in the root README. Do not treat devnet values as production configuration. The upgrade authority is responsible for pool initialization and should be a deliberate key or a multisig for any real deployment.

## Verification

The program has Rust brute tests and a TypeScript LiteSVM contract suite. The backend and app have their own test suites. A separate devnet integration suite sends real transactions and must only be run with funded test wallets and explicit devnet configuration. It is not part of the ordinary backend test command.

See the root README for the current recorded test results and commands.
