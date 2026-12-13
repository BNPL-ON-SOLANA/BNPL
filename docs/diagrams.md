# BNPL flow diagrams

## Architecture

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
  Program --> PurchaseRecord[Purchase record]
  Program --> Vault[Settlement vault]
  Vault -->|Settlement tokens| Merchant[Merchant]
  Wallet -->|Signed repayment transaction| Program
  CustomerCredit --> Program
  PurchaseRecord --> Program
  PoolConfig --> Program
```

## Purchase and repayment

```mermaid
sequenceDiagram
  actor Customer
  participant Wallet
  participant Frontend
  participant Backend
  participant Program
  participant Vault
  Customer->>Frontend: Choose merchant and amount
  Frontend->>Backend: Request Solana Pay transaction
  Backend-->>Frontend: Return unsigned transaction
  Frontend->>Wallet: Request customer signature
  Wallet->>Program: Submit purchase transaction
  Program->>Vault: Transfer settlement tokens to merchant
  Customer->>Frontend: Choose an amount to repay
  Frontend->>Wallet: Request repayment signature
  Wallet->>Program: Submit repayment transaction
  Program->>Vault: Transfer repayment tokens into vault
```

## Purchase states

```mermaid
stateDiagram-v2
  [*] --> Outstanding
  Outstanding --> Repaid: Full repayment
  Outstanding --> Overdue: Marked after due time
  Overdue --> Repaid: Full repayment
```
