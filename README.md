# BNPL on Solana Pay

BNPL on Solana Pay lets a customer pay a registered merchant now and repay the pool later. The program tracks each customer's credit limit and debt on Solana. It gives a customer more time to pay without asking the merchant to wait for repayment.

The backend helps prepare a checkout and show account information. It is advisory only. The Solana program is the final authority for credit limits, merchant status, purchase records, token transfers and repayments.

## Live devnet addresses

The values below were read from the devnet pool account using the repository decoder and the public devnet RPC.

| Item | Address |
| --- | --- |
| Program | `4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM` |
| Pool config | `HSHnrGnV6EUHfJo4SiWzc76B2nxzAs9LXxCpM8eEC9re` |
| Settlement mint | `BkATC8byDEz23MTDb4XDeGo5bcyoCqi3n1x7kTDjD6Xg` |
| Pool vault | `Gk9Sy1pW1JNbB9aA8T25eiLMwmc4uFsKs59NWUSXYcwc` |

The pool config, mint and vault are live account values and can change if the program is redeployed or a new pool is created. Do not send funds without checking the current devnet state.

## How the system works

The customer uses a wallet in the frontend. The backend returns merchant details and an unsigned transaction for the Solana Pay checkout. The customer reviews and signs it. The program checks the customer's available credit and the merchant status, then transfers settlement tokens from the vault to the merchant. Repayment moves tokens from the customer back to the vault.

### Architecture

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

### Purchase and repayment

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

### Purchase states

```mermaid
stateDiagram-v2
  [*] --> Outstanding
  Outstanding --> Repaid: Full repayment
  Outstanding --> Overdue: Marked after due time
  Overdue --> Repaid: Full repayment
```

See the [project specification](docs/specification.md) and [API contract](docs/api-contract.md) for additional details.

## Program addresses

| Address | Seeds | Purpose |
| --- | --- | --- |
| Pool config | `pool` | Stores the administrator, mint, vault and reserve settings |
| Customer credit | `credit`, customer address | Stores the credit limit, used credit and overdue count |
| Merchant | `merchant`, merchant address | Stores merchant ownership and active status |
| Purchase | `purchase`, customer address, sixteen byte purchase identifier | Stores the debt and its status |
| Vault token account | Associated token address for the pool config and settlement mint | Holds settlement tokens for purchases and repayments |

## Program instructions

| Instruction | Who can call it |
| --- | --- |
| `initialize_pool` | The program upgrade authority only |
| `create_customer_credit` | The customer creating their own account |
| `set_credit_limit` | The pool administrator |
| `register_merchant` | The merchant wallet registering itself |
| `set_merchant_active` | The pool administrator |
| `deposit_liquidity` | A token holder depositing into the pool |
| `withdraw_liquidity` | The pool administrator, within the withdrawal reserve rule |
| `authorize_purchase` | The customer paying an active merchant |
| `repay_purchase` | The customer who owns the purchase |
| `mark_overdue` | Any caller after the purchase due time |

## Security notes

The backend credit check is advisory. The program checks credit and account state again before any purchase.

Only the upgrade authority can initialize the pool. The configured minimum liquidity reserve limits administrator withdrawals. A purchase may draw the vault below that reserve.

The backend permits the configured frontend origin and localhost origins during development on customer and setup routes. The Solana Pay routes allow any origin because wallets call them directly and they return merchant labels or unsigned transactions.

Never commit keypairs, secret phrases or environment files. The upgrade authority should be a deliberate key and should be a multisig for any real deployment.

## Test suites

Run these commands from the repository root.

| Suite | Command |
| --- | --- |
| Rust brute suite | `cd program && cargo test --test brute` |
| Program type check and LiteSVM tests | `cd program && npm run ci:test` |
| Backend tests | `cd backend && npm test` |
| Backend TypeScript check | `cd backend && npm run build` |
| App tests, type check and build | `cd app && npm test` |
| App TypeScript check | `cd app && npm run typecheck` |

The Rust test target is named `brute`. The text filter form `cargo test brute` matches no test names in this repository, so use the target command in the table.

The real devnet suite is opt in and is separate from the backend test command. Set `RPC_URL`, `PROGRAM_ID`, `SETTLEMENT_MINT`, `MERCHANT_WALLET`, `ADMIN_KEYPAIR`, `MERCHANT_KEYPAIR` and `CUSTOMER_KEYPAIR`, then run `cd backend && npm run test:devnet`. It refuses any cluster other than devnet and sends real transactions. Use funded test wallets only. No live transactions were sent for this documentation change.

## Test results

### Program test suite (local LiteSVM)

![Program test output one](docs/screenshots/program-test1.png)

![Program test output two](docs/screenshots/program-test2.png)

Run on 13 Dec 2026 by Laolu: 70 passed, 0 failed, 1 ignored (the long fuzz soak test). Command: `cd program && cargo test -p bnpl_program --test brute`

### Devnet integration suite

![Devnet test suite status](docs/screenshots/devnet-tests.png)

Command: `cd backend && npm run test:devnet`

11 of 12 cases passed. Case 12 (pool initialization by a non upgrade authority) failed because the deployed devnet build did not match main. The call was still rejected.

### Other suites

* Backend tests: `cd backend && npm test`
* App tests: `cd app && npm test`

## Team

James maintains the backend and shared API contract. George maintains the app. Laolu maintains the Solana program and its IDL.

## Not done yet

1. Run the real devnet suite with funded test wallets and the required environment values.
2. Complete any team review and approval before a production deployment.
3. Choose and protect the upgrade authority with a deliberate key or a multisig before any real deployment.

The project does not deploy to mainnet as part of this work.
