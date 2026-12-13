# BNPL flow diagrams

## Architecture

```mermaid
flowchart LR
  Customer --> Wallet
  Wallet --> Frontend
  Frontend --> Backend
  Backend --> SolanaPayRequest
  SolanaPayRequest --> Wallet
  Wallet --> Program
  Program --> Vault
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
