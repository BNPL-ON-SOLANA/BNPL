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
