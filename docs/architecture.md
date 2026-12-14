# BNPL on Solana Pay architecture

## Overview

The app prepares a Solana Pay transaction request using the configured backend URL. A wallet asks the backend for merchant details and an unsigned purchase transaction. The wallet presents the transaction to the customer, then signs and submits it to the Solana program.

The backend may advise whether a purchase appears eligible, but the program makes the final decision. The program reads the pool config, customer credit account and merchant account, creates a purchase record and transfers settlement tokens from the vault to the merchant. Repayment transfers tokens from the customer back to the vault.

## Component flow

```mermaid
flowchart LR
  Customer[Customer] --> Wallet[Customer wallet]
  Wallet --> Frontend[Frontend]
  Frontend -->|Checkout| SolanaPay[Solana Pay request]
  SolanaPay -->|Metadata or transaction request| Backend[Backend<br/>Advisory credit check<br/>Builds unsigned transaction]
  Backend -->|Unsigned transaction| SolanaPay
  SolanaPay --> Wallet
  Wallet -->|Signed purchase transaction| Program[BNPL program]
  Program --> PoolConfig[Pool config]
  Program --> CustomerCredit[Customer credit]
  Program --> MerchantAccount[Merchant account]
  Program --> PurchaseRecord[Purchase record]
  Program --> Vault[Settlement vault]
  Vault -->|Settlement tokens| Merchant[Merchant]
  Wallet -->|Signed repayment transaction| Program
  CustomerCredit --> Program
  PurchaseRecord --> Program
  PoolConfig --> Program
```

## Purchase and repayment sequence

```mermaid
sequenceDiagram
  actor Customer
  participant Wallet
  participant Frontend
  participant Backend
  participant Program
  participant Vault
  participant Merchant
  Customer->>Frontend: Choose merchant and amount
  Frontend->>Wallet: Show Solana Pay request
  Wallet->>Backend: Request metadata and unsigned transaction
  Backend->>Backend: Check credit and build transaction
  Backend-->>Wallet: Return unsigned transaction
  Wallet->>Customer: Request approval
  Customer->>Wallet: Approve and sign
  Wallet->>Program: Submit signed purchase
  Program->>Program: Validate credit, merchant and vault
  Program->>Vault: Transfer settlement tokens
  Vault->>Merchant: Settle purchase
  Wallet->>Frontend: Return transaction signature
  Frontend->>Backend: Confirm purchase with signature and reference
  Customer->>Frontend: Choose repayment amount
  Frontend->>Wallet: Request repayment signature
  Wallet->>Program: Submit signed repayment
  Program->>Vault: Return settlement tokens
```

## Components and trust boundaries

| Component | Responsibility | Trust boundary |
| --- | --- | --- |
| Frontend | Creates checkout requests, shows account data and asks the wallet to sign | Input and URL values are validated before use |
| Customer wallet | Presents, signs and submits transactions | Customer keys remain in the wallet |
| Backend | Provides metadata, eligibility advice, unsigned transactions and pending order tracking | It cannot authorize a purchase without the customer signature |
| Solana program | Validates credit, merchant, debt and token account rules | Authoritative source for on chain state changes |
| Settlement vault | Holds pool tokens and funds merchant purchases | Token transfers are constrained by program authority and settlement mint |
| Merchant | Receives settlement and registers its own wallet | Must have an active on chain merchant account |

## On chain state

The pool config PDA is derived from the `pool` seed. Customer credit accounts use `credit` and the customer public key. Merchant accounts use `merchant` and the merchant public key. Purchase records use `purchase`, the customer public key and a sixteen byte purchase identifier.

The pool config identifies the administrator, settlement mint, vault, repayment period and minimum withdrawal reserve. Customer credit accounts track the limit, used credit and overdue count. Merchant accounts store the owner and active flag. Purchase records store the debt and its status.

## Security behavior

The backend credit check is advisory. The program repeats the required checks when processing a purchase. Only the program upgrade authority can initialize the pool. Customers sign purchases and repayments with their own wallets.

The minimum liquidity reserve restricts administrator withdrawals. It does not prevent purchases from reducing vault liquidity below the reserve. Repayment remains possible for overdue purchases, and a fully repaid overdue purchase clears one overdue count.

The app requires an HTTPS backend URL for wallet actionable Solana Pay requests. The pay routes permit wallet origins because they return a label or an unsigned transaction. Customer and setup routes use the configured frontend origin, with localhost permitted during development.
