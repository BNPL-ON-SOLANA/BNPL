import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { buildDepositLiquidity, buildInitializePool, buildSetCreditLimit, buildSetMerchantActive, buildWithdrawLiquidity } from "../src/chain/builders.js";
import { RealChainReader } from "../src/chain/reader.js";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const rpcUrl = required("RPC_URL");
if (rpcUrl.toLowerCase().includes("mainnet")) throw new Error("The admin script only permits devnet or local RPC URLs");
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(required("ADMIN_KEYPAIR"), "utf8")) as number[]));
const connection = new Connection(rpcUrl, "confirmed");
const programId = new PublicKey(process.env.PROGRAM_ID ?? "4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM");
const settlementMint = new PublicKey(required("SETTLEMENT_MINT"));
const poolAddress = new PublicKey(required("POOL_ADDRESS"));
const reader = new RealChainReader(connection, programId, poolAddress);
const command = process.argv[2];
const args = process.argv.slice(3);
function print(value: unknown) { console.log(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)); }

function amount(index: number) { return BigInt(args[index] ?? "0"); }
function wallet(index: number, fallback?: string) { return new PublicKey(args[index] ?? fallback ?? ""); }

async function send(transaction: ReturnType<typeof buildInitializePool>["transaction"]) {
  const latest = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = latest.blockhash;
  transaction.partialSign(admin);
  const signature = await connection.sendRawTransaction(transaction.serialize());
  await connection.confirmTransaction({ signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
  console.log(`signature ${signature}`);
  return signature;
}

async function main() {
  if (command === "init-pool") {
    await send(buildInitializePool({ admin: admin.publicKey, settlementMint, repaymentPeriodSeconds: amount(0), minimumLiquidityReserve: amount(1), recentBlockhash: admin.publicKey.toBase58(), programId }).transaction);
    print(await reader.getPoolConfig());
  } else if (command === "deposit") {
    await send(buildDepositLiquidity({ provider: admin.publicKey, settlementMint, amount: amount(0), recentBlockhash: admin.publicKey.toBase58(), programId }).transaction);
    print(await reader.getPoolConfig());
  } else if (command === "withdraw") {
    await send(buildWithdrawLiquidity({ admin: admin.publicKey, settlementMint, amount: amount(0), recentBlockhash: admin.publicKey.toBase58(), programId }).transaction);
    print(await reader.getPoolConfig());
  } else if (command === "activate-merchant") {
    const merchant = wallet(0, process.env.MERCHANT_WALLET);
    await send(buildSetMerchantActive({ admin: admin.publicKey, merchant, active: true, recentBlockhash: admin.publicKey.toBase58(), programId }).transaction);
    print(await reader.getMerchantAccount(merchant));
  } else if (command === "set-limit") {
    const customer = wallet(0);
    await send(buildSetCreditLimit({ admin: admin.publicKey, customer, newLimit: amount(1), recentBlockhash: admin.publicKey.toBase58(), programId }).transaction);
    print(await reader.getCreditAccount(customer));
  } else if (command === "status") {
    print(await reader.getPoolConfig());
  } else {
    throw new Error("Usage: admin.ts init-pool period reserve | deposit amount | withdraw amount | activate-merchant wallet | set-limit customer limit | status");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Admin command failed");
  process.exitCode = 1;
});
