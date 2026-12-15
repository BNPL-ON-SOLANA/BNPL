# BNPL backend

This folder contains the backend for BNPL on Solana Pay.

The backend builds unsigned transactions. The customer wallet signs them.

The chain folder contains the program contract in one place. It is ready for the real IDL.

The config folder loads and checks environment values.

The routes folder contains HTTP endpoints.

The services folder will contain application logic.

The errors folder will contain safe API errors.

The tests folder contains backend tests.

## Run

Copy `.env.example` to `.env`.

Run `npm install`.

Run `npm run dev`.

The health endpoint is `GET /health`.

Use `CHAIN_MODE=mock` until the program IDL is available.

The credit check is advisory only. The on chain program is final.

## Endpoints

`GET /health` returns service health.

`GET /pay/:merchantId` returns merchant label and icon.

`POST /pay/:merchantId` takes account, amount, and reference. It returns an unsigned transaction.

`POST /purchases/confirm` records a confirmed purchase.

`GET /orders/:reference` returns `pending`, `confirmed`, or `expired` for a payment reference.

`GET /customers/:wallet/credit` returns credit data.

`GET /customers/:wallet/purchases` returns purchase history. Real mode reads purchase records from chain. A known transaction signature is included from the local database.

`GET /repay/:purchaseId` returns the repayment label and icon.

`POST /repay/:purchaseId?amount=...` takes the customer account in the body and returns an unsigned repayment transaction. Mock mode returns `REPAY_REAL_MODE_ONLY`.

## Environment

The required names are `RPC_URL`, `PROGRAM_ID`, `POOL_ADDRESS`, `SETTLEMENT_MINT`, and `CHAIN_MODE`.

`MERCHANT_WALLET` is also required when `CHAIN_MODE=real`.

The optional names are `PORT`, `DATABASE_PATH`, `ORDER_TTL_SECONDS`, `PENDING_ORDER_GRACE_SECONDS`, and `CONFIRM_SWEEP_SECONDS`.

The database path defaults to `./data/bnpl.sqlite`. The server creates its parent folder on startup. Mount persistent storage at that folder when hosting the backend.

The order TTL defaults to 900 seconds. `PENDING_ORDER_TTL_SECONDS` remains supported as an older name.

The pending order grace period defaults to 3600 seconds.

`CONFIRM_SWEEP_SECONDS` defaults to 15 seconds. In real mode, a background sweeper checks pending references within the order TTL plus grace period and confirms matching successful transactions. It runs only in the server process, does not start in tests, and stops when the server shuts down.

After its TTL, an order can still be confirmed during the grace period when a successful chain transaction contains its reference and the matching purchase record exists. Without that chain evidence, confirmation returns `ORDER_EXPIRED`.

Mock mode uses fake chain responses and a fixed placeholder blockhash. It does not start the confirmation sweeper.

Real mode uses devnet RPC for account reads, transaction checks, blockhashes, and unsigned transaction construction.

Real mode customer purchase history is read from the program accounts using the PurchaseRecord discriminator and the customer at account offset 8. Repayment requests are unsigned and require the connected customer wallet to simulate, approve, sign, and send the transaction.

For real mode, set the program ID, pool address, settlement mint, merchant wallet, and devnet RPC URL. Then run `npm run dev`.

The pool PDA uses seed `pool`.

The credit PDA uses seeds `credit` and the customer wallet.

The merchant PDA uses seeds `merchant` and the merchant wallet.

The purchase PDA uses seeds `purchase`, the customer wallet, and the 16 byte purchase ID.

The vault is the associated token account of the pool PDA for the settlement mint.

## Mock scope

Mock mode uses a demo merchant, fake chain accounts, a fake blockhash, and a local SQLite store.

The real chain reader decodes the account layouts represented in the checked program contract.

The program contract is in `src/chain/contract.ts`.

## Not done yet

The deployed devnet program may still contain old customer credit layouts.

The backend tries the new layout first and falls back to the old layout.

The merged program must be deployed before the overdue and merchant commands can be used in production.

## Tests

Run `npm install`.

Run `npm run build`.

Run `npm test`.

The API uses these error codes for common review cases.

`ORDER_EXPIRED` means the pending order passed its TTL.

`ORDER_NOT_FOUND` means no live pending order exists.

`DUPLICATE_SIGNATURE` means the transaction signature was already used.

`REFERENCE_REQUIRED` means real confirmation needs a reference.

`IDL_NOT_READY` means a real chain read needs the program IDL.

On machines that cannot download Node headers, set `npm_config_nodedir` to the local Node install before running npm install or npm ci.

## Contract checks

The discriminators and account order were taken from the PR 3 Rust source.

Check them against the IDL once it is published.

Run the IDL check script with `npx tsx`, passing the path to `bnpl_program.json`.

## Devnet setup

Set `RPC_URL` to a devnet URL.

Set `PROGRAM_ID`, `POOL_ADDRESS`, and `SETTLEMENT_MINT` from the deployed program setup.

Set `ADMIN_KEYPAIR` to a local keypair file path. Never commit that file.

Set `MERCHANT_KEYPAIR` to a local merchant keypair file path for merchant registration.

Set `CUSTOMER_KEYPAIR` to a local customer keypair file path for customer commands.

Run the admin script init pool command with period 259200 and reserve 0.

Run the admin script register merchant command before merchant activation.

Run the admin script activate merchant command with the merchant wallet.

Run the admin script set limit command with the customer wallet and 1000000.

Run `npx tsx scripts/admin.ts deposit 1000000`.

Run `npx tsx scripts/admin.ts status`.

Run the admin script create credit command to create the customer credit account.

Run `npx tsx scripts/admin.ts buy 50000` to authorize a purchase for the configured merchant.

Run `npx tsx scripts/admin.ts repay PURCHASE_ID_HEX 50000` to repay a purchase.

The admin script refuses mainnet URLs and never prints the secret key.

From the backend folder, run the deployed account check with `npx tsx` and provide the customer wallet as its first argument after setting `RPC_URL` and `PROGRAM_ID`. It reports the upgrade authority, deployment slot, pool config, and customer credit account layout without sending transactions.
