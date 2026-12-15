# BNPL on Solana Pay — Frontend

This folder contains the Next.js frontend for the BNPL on
Solana Pay project.

The application integrates Solana wallets, merchant checkout
requests, customer credit information, and the backend API.

## Features

- Solana wallet connection.
- Customer and merchant dashboards.
- Backend API integration.
- Customer credit and purchase information.
- Solana Pay transaction request links.
- Payment QR code generation.
- Merchant purchase confirmation by payment reference.
- Browser-based checkout preview.
- Checkout request validation.
- API error and timeout handling.
- Production mock confirmation protection.

## Prerequisites

- Node.js 22 recommended for CI compatibility.
- npm 10 recommended for CI compatibility.
- A compatible Solana wallet.
- Access to the configured backend API.

## Local setup

Install dependencies:

```bash
npm ci
```

Copy `.env.example` to `.env.local`.

For Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Do not overwrite an existing environment configuration
without reviewing it first.

## Environment configuration

```env
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION=false
```

### Environment variables

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | Solana RPC endpoint |
| `NEXT_PUBLIC_API_BASE_URL` | Backend API base URL |
| `NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION` | Local development mock confirmation flag |

The backend API URL must be explicitly configured.
There is no hardcoded localhost fallback.

Wallet-compatible transaction requests require a reachable
HTTPS backend endpoint.

Mock confirmation is restricted to development mode
and is disabled in production builds.

Keep mock confirmation disabled in hosted environments.

Never commit `.env.local`, private keys, wallet keypairs,
or other sensitive credentials.

## Running locally

Start the backend separately according to its documentation.

The default local backend port is 3000.

Start the frontend on port 3001 to avoid a port conflict:

```bash
npm run dev -- --port 3001
```

Open:

- Homepage: http://localhost:3001
- Customer: http://localhost:3001/customer
- Merchant: http://localhost:3001/merchant

## Solana Pay transaction request workflow

1. The merchant connects a wallet.
2. The merchant prepares an order.
3. The frontend validates the checkout request.
4. A unique payment reference identifies the request.
5. The frontend generates a Solana Pay link and QR code
   when a valid HTTPS backend is configured.
6. The customer opens the request in a compatible wallet.
7. The wallet requests transaction information from
   the backend.
8. The backend constructs and returns the transaction.
9. The customer reviews and approves the transaction.
10. Transaction execution and confirmation must be
    independently verified.

### Backend transaction request endpoint

```text
GET /pay/:merchantId
POST /pay/:merchantId?amount=...&reference=...
```

The POST request includes the customer's public wallet
address in the request body.

### Solana Pay URL format

The transaction request endpoint is URL-encoded and
prefixed with the Solana Pay scheme.

```text
solana:<encoded-https-transaction-request-url>
```

The frontend supports copying the payment link, opening
it in a compatible wallet, and downloading the QR code.

Reference:

https://solana.com/developers/docs/tools/solana-pay/specification/version1

## Purchase confirmation by reference

After the Solana Pay QR code is ready, the merchant
dashboard checks the payment reference every two seconds
for up to two minutes. It accepts only a successful
confirmed or finalized transaction, then sends its
signature and reference to the backend for verification.

The dashboard shows the confirmed purchase ID and a
devnet explorer link. If checking times out or the backend
rejects confirmation, the dashboard shows the error and
offers a Check again button. Polling stops when the order
is cleared or the page is left.

## Browser checkout preview

The browser checkout page is a separate, read-only
development preview.

It allows customers to review checkout information without
initiating a wallet transaction.

A local HTTP backend can be used for development API
requests, but not for generating wallet-compatible
Solana Pay transaction request links.

## Security and development limitations

- Use only team-approved devnet backend configurations.
- Never sign or submit mock transactions.
- Payment amounts currently use raw integer units.
- Do not interpret raw amounts as USDC without verifying
  the settlement token's decimals.
- Generating or scanning a QR code does not confirm payment.
- Clearing a local order does not revoke a shared link
  or cancel an existing backend order.
- Backend validation and transaction confirmation remain
  essential.
- Real wallet interoperability and end-to-end devnet
  signing and confirmation require integration testing.

## Testing

Run the unit tests:

```bash
npm run test:unit
```

Run TypeScript validation:

```bash
npm run typecheck
```

Create a production build:

```bash
npm run build
```

Run the complete frontend validation suite:

```bash
npm test
```

### Unit test coverage

| Test suite | Tests |
| --- | ---: |
| Credit calculations | 30 |
| API client | 9 |
| API configuration | 15 |
| Checkout validation | 38 |
| Solana Pay transaction requests | 26 |
| Reference signature polling | 4 |
| Total | 122 |

## CI compatibility

To reproduce the CI Node.js and npm versions locally:

```bash
npx --yes --package=node@22 --package=npm@10 -- npm test
```

On Windows PowerShell, use `npx.cmd` if script execution
policies prevent the standard command from running.

## Project structure

```text
app/
  checkout/
  customer/
  merchant/

src/
  components/
  lib/
    api/
    solana-pay/
  types/

tests/
```

## Integration status

The frontend transaction request links, QR generation,
backend configuration, and production mock confirmation
protection are implemented.

Live wallet signing and purchase confirmation must be
validated against the team's approved real-mode devnet
backend before the payment workflow can be considered
fully verified.
