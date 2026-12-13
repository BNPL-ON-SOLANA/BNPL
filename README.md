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
  Frontend --> Backend[Backend<br/>Advisory credit check<br/>Builds unsigned transaction]
  Backend -->|Solana Pay request response| Wallet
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

<table>
<thead><tr><th>Address</th><th>Seeds</th><th>Purpose</th></tr></thead>
<tbody>
<tr><td>Pool config</td><td><code>pool</code></td><td>Stores the administrator, mint, vault and reserve settings</td></tr>
<tr><td>Customer credit</td><td><code>credit</code>, customer address</td><td>Stores the credit limit, used credit and overdue count</td></tr>
<tr><td>Merchant</td><td><code>merchant</code>, merchant address</td><td>Stores merchant ownership and active status</td></tr>
<tr><td>Purchase</td><td><code>purchase</code>, customer address, sixteen byte purchase identifier</td><td>Stores the debt and its status</td></tr>
<tr><td>Vault token account</td><td>Associated token address for the pool config and settlement mint</td><td>Holds settlement tokens for purchases and repayments</td></tr>
</tbody>
</table>

## Program instructions

<table>
<thead><tr><th>Instruction</th><th>Who can call it</th></tr></thead>
<tbody>
<tr><td><code>initialize_pool</code></td><td>The program upgrade authority only</td></tr>
<tr><td><code>create_customer_credit</code></td><td>The customer creating their own account</td></tr>
<tr><td><code>set_credit_limit</code></td><td>The pool administrator</td></tr>
<tr><td><code>register_merchant</code></td><td>The merchant wallet registering itself</td></tr>
<tr><td><code>set_merchant_active</code></td><td>The pool administrator</td></tr>
<tr><td><code>deposit_liquidity</code></td><td>A token holder depositing into the pool</td></tr>
<tr><td><code>withdraw_liquidity</code></td><td>The pool administrator, within the withdrawal reserve rule</td></tr>
<tr><td><code>authorize_purchase</code></td><td>The customer paying an active merchant</td></tr>
<tr><td><code>repay_purchase</code></td><td>The customer who owns the purchase</td></tr>
<tr><td><code>mark_overdue</code></td><td>Any caller after the purchase due time</td></tr>
</tbody>
</table>

## Security notes

The backend credit check is advisory. The program checks credit and account state again before any purchase.

Only the upgrade authority can initialize the pool. The configured minimum liquidity reserve limits administrator withdrawals. A purchase may draw the vault below that reserve.

The backend permits the configured frontend origin and localhost origins during development on customer and setup routes. The Solana Pay routes allow any origin because wallets call them directly and they return merchant labels or unsigned transactions.

Never commit keypairs, secret phrases or environment files. The upgrade authority should be a deliberate key and should be a multisig for any real deployment.

## Test suites

Run these commands from the repository root.

<table>
<thead><tr><th>Suite</th><th>Command</th></tr></thead>
<tbody>
<tr><td>Rust brute suite</td><td><code>cd program &amp;&amp; cargo test &#45;&#45;test brute</code></td></tr>
<tr><td>Program type check and LiteSVM tests</td><td><code>cd program &amp;&amp; npm run ci:test</code></td></tr>
<tr><td>Backend tests</td><td><code>cd backend &amp;&amp; npm test</code></td></tr>
<tr><td>Backend TypeScript check</td><td><code>cd backend &amp;&amp; npm run build</code></td></tr>
<tr><td>App tests, type check and build</td><td><code>cd app &amp;&amp; npm test</code></td></tr>
<tr><td>App TypeScript check</td><td><code>cd app &amp;&amp; npm run typecheck</code></td></tr>
</tbody>
</table>

The Rust test target is named `brute`. The text filter form `cargo test brute` matches no test names in this repository, so use the target command in the table.

The real devnet suite is opt in and is separate from the backend test command. Set `RPC_URL`, `PROGRAM_ID`, `SETTLEMENT_MINT`, `MERCHANT_WALLET`, `ADMIN_KEYPAIR`, `MERCHANT_KEYPAIR` and `CUSTOMER_KEYPAIR`, then run <code>cd backend &amp;&amp; npm run test:devnet</code>. It refuses any cluster other than devnet and sends real transactions. Use funded test wallets only. No live transactions were sent for this documentation change.

## Test results

<img src="docs/screenshots/devnet&#45;tests.png" alt="Devnet test suite status">

The image states that the devnet suite was not run because its required environment values were not configured. The local verification results are:

<p>Rust brute suite: 70 passed and 1 ignored. Program LiteSVM suite: 6 passed. Backend suite: 75 passed. App suite: 75 passed. Backend TypeScript check: passed. App TypeScript check: passed. Devnet suite: not run because all seven required environment values were absent.</p>

## Team

James maintains the backend and shared API contract. George maintains the app. Laolu maintains the Solana program and its IDL.

## Not done yet

<ol>
<li>Run the real devnet suite with funded test wallets and the required environment values.</li>
<li>Complete any team review and approval before a production deployment.</li>
<li>Choose and protect the upgrade authority with a deliberate key or a multisig before any real deployment.</li>
</ol>

The project does not deploy to mainnet as part of this work.
