# Backend lane

This folder is the Node.js, TypeScript, Express and Prisma lane for BNPL on Solana Pay. It contains only a health endpoint and project structure. It has no business logic and no database models yet.

## Local commands

Run `npm install` in this folder.

Copy `.env.example` to `.env` for local development, then set a local PostgreSQL connection string. Do not commit `.env`.

Run `npm test` to run the health endpoint test.

Run `npm run typecheck` to check the TypeScript files.

Run `npm run dev` to start the local server on port 3001.
