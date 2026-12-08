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

`GET /customers/:wallet/credit` returns credit data.

`GET /customers/:wallet/purchases` returns purchase history.

## Environment

The required names are `RPC_URL`, `PROGRAM_ID`, `POOL_ADDRESS`, `SETTLEMENT_MINT`, and `CHAIN_MODE`.

The optional names are `PORT`, `DB_PATH`, `PENDING_ORDER_TTL_SECONDS`, and `PENDING_ORDER_GRACE_SECONDS`.

The pending order TTL defaults to 900 seconds.

The pending order grace period defaults to 3600 seconds.

Mock mode uses fake chain responses and supports unsigned placeholder transactions.

Real mode uses RPC for transaction checks. Payment transaction construction returns 501 until real builders exist.

## Mock scope

Mock mode uses a demo merchant, fake chain accounts, a fake blockhash, and a local SQLite store.

The real chain reader waits for Laolu's published IDL.

The program contract is in `src/chain/contract.ts`.

## Tests

Run `npm install`.

Run `npm run build`.

Run `npm test`.

The API uses these error codes for common review cases.

`ORDER_EXPIRED` means the pending order passed its TTL.

`ORDER_NOT_FOUND` means no live pending order exists.

`DUPLICATE_SIGNATURE` means the transaction signature was already used.

`REFERENCE_REQUIRED` means real confirmation needs a reference.

`TX_BUILDER_NOT_READY` means real transaction builders need the program IDL.

`IDL_NOT_READY` means a real chain read needs the program IDL.

On machines that cannot download Node headers, set `npm_config_nodedir` to the local Node install before running npm install or npm ci.

## Not done yet

The instruction builders are placeholders until the real IDL is published.

The blockhash is fake in mock mode.

The real chain reader depends on the published IDL.

## Waiting on the program IDL

Real transaction builders are waiting on the program IDL.

Real credit and vault reads are waiting on the program IDL.

Purchase record decoding is waiting on the program IDL.

The merchant settlement account check is waiting on the program IDL.

Amount and merchant matching during confirmation are waiting on the program IDL.
