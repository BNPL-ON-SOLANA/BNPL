# Backend hosting

The backend can run on a public host that provides HTTPS and persistent storage.

## Environment

Set `CHAIN_MODE`, `RPC_URL`, `PROGRAM_ID`, `POOL_ADDRESS` and `SETTLEMENT_MINT`.

Set `FRONTEND_ORIGIN` to the exact public URL of the frontend so browser requests from that site receive CORS permission. The `/pay` routes are open to any origin because wallets call them directly.

Set `PORT` if the host does not provide it automatically. Set `DATABASE_PATH` if the database should use a path other than the default `./data/bnpl.sqlite`. Set `ICON_URL` to use a merchant icon other than the safe default.

When `CHAIN_MODE` is `real`, also set `MERCHANT_WALLET`. Real mode needs `RPC_URL`, `PROGRAM_ID`, `POOL_ADDRESS` and `SETTLEMENT_MINT` to read the deployed program and pool.

## Persistent storage

Mount a persistent volume at the folder that contains `DATABASE_PATH`. The default database folder is `./data`. The server creates this folder when it starts.

## Health and start

Use `/health` as the host health check path.

The container start command is `npm start`.

## Key safety

Never set or upload an admin, merchant or customer keypair on the host. The server builds unsigned transactions for customer wallets and does not need a private key.
