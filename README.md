# BNPL on Solana Pay

BNPL on Solana Pay is a capstone project for exploring a Buy Now, Pay Later checkout flow through Solana Pay. This repository currently contains only a shared codebase skeleton. Product rules and program instructions will be added after the team agrees on the specification.

## Folder map

`program/` contains the Rust Anchor program and TypeScript LiteSVM tests. Laolu owns this lane.

`backend/` contains the Node.js, TypeScript, Express and Prisma backend. James owns this lane.

`app/` contains the Next.js customer and merchant interface, with Solana wallet support. George owns this lane.

`docs/` contains shared project notes and the API contract.

## Run each lane

From `program/`, install the packages with `npm install`, build with `npm run build`, and test with `npm test`.

From `backend/`, install the packages with `npm install`, and test with `npm test`.

From `app/`, install the packages with `npm install`, and run the development server with `npm run dev`.

Each lane has a README with its exact local commands. The skeleton uses local or devnet settings only. It does not include keys, seed phrases or environment files.

## Team workflow

After the skeleton is merged, create a branch from the latest `main`. Use `feat/<your-name>-<short-topic>` for a feature and `fix/<your-name>-<short-topic>` for a bug fix. Keep pull requests small and focused. Work only in your own lane unless the group agrees to a shared change. Open a pull request against `main` with the pull request template. James reviews and merges pull requests.

The shared files are `docs/api-contract.md` and the program IDL. James owns the API contract and Laolu owns the program IDL. Tell the group before changing either file.
