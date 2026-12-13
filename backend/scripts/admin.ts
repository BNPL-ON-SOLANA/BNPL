import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { buildAuthorizePurchase, buildCreateCustomerCredit, buildDepositLiquidity, buildInitializePool, buildMarkOverdue, buildRegisterMerchant, buildRepayPurchase, buildSetCreditLimit, buildSetMerchantActive, buildWithdrawLiquidity } from "../src/chain/builders.js";
import { PROGRAM_ID } from "../src/chain/contract.js";
import { findPoolPda } from "../src/chain/pda.js";
import { RealChainReader } from "../src/chain/reader.js";
import { isAllowedAdminRpc } from "../src/config/admin-network.js";
function required(name: string) { const value = process.env[name]; if (!value) throw new Error(`${name} is required`); return value; }
function readKeypair(name: string) { return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(required(name), "utf8")) as number[])); }
function print(value: unknown) { console.log(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)); }

const rpcUrl = required("RPC_URL");
const connection = new Connection(rpcUrl, "confirmed");
const programId = new PublicKey(process.env.PROGRAM_ID ?? PROGRAM_ID);
const settlementMint = new PublicKey(required("SETTLEMENT_MINT"));
const poolAddress = findPoolPda(programId);
const reader = new RealChainReader(connection, programId, poolAddress);
const command = process.argv[2];
const args = process.argv.slice(3);
function amount(index: number) { return BigInt(args[index] ?? "0"); }
function wallet(index: number, fallback?: string) { return new PublicKey(args[index] ?? fallback ?? ""); }
async function assertAllowedNetwork() {
  const genesisHash = await connection.getGenesisHash();
  if (!isAllowedAdminRpc(rpcUrl, genesisHash)) throw new Error("Admin script only permits Solana devnet or a local validator");
}

async function send(transaction: ReturnType<typeof buildInitializePool>["transaction"], signer: Keypair) {
  const latest = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = latest.blockhash;
  transaction.partialSign(signer);
  const signature = await connection.sendRawTransaction(transaction.serialize());
  await connection.confirmTransaction({ signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
  console.log(`signature ${signature}`);
}

async function main() {
  await assertAllowedNetwork();
  const adminCommands = ["init-pool", "deposit", "withdraw", "activate-merchant", "deactivate-merchant", "set-limit", "mark-overdue"];
  const admin = adminCommands.includes(command ?? "") ? readKeypair("ADMIN_KEYPAIR") : undefined;
  if (command === "init-pool") {
    await send(buildInitializePool({ admin: admin!.publicKey, settlementMint, repaymentPeriodSeconds: amount(0), minimumLiquidityReserve: amount(1), recentBlockhash: admin!.publicKey.toBase58(), programId }).transaction, admin!);
    print(await reader.getPoolConfig());
  } else if (command === "deposit") {
    await send(buildDepositLiquidity({ provider: admin!.publicKey, settlementMint, amount: amount(0), recentBlockhash: admin!.publicKey.toBase58(), programId }).transaction, admin!);
    print(await reader.getPoolConfig());
  } else if (command === "withdraw") {
    await send(buildWithdrawLiquidity({ admin: admin!.publicKey, settlementMint, amount: amount(0), recentBlockhash: admin!.publicKey.toBase58(), programId }).transaction, admin!);
    print(await reader.getPoolConfig());
  } else if (command === "register-merchant") {
    const merchant = readKeypair("MERCHANT_KEYPAIR");
    await send(buildRegisterMerchant({ merchant: merchant.publicKey, recentBlockhash: merchant.publicKey.toBase58(), programId }).transaction, merchant);
    print(await reader.getMerchantAccount(merchant.publicKey));
  } else if (command === "activate-merchant") {
    const merchant = wallet(0, process.env.MERCHANT_WALLET);
    await send(buildSetMerchantActive({ admin: admin!.publicKey, merchant, active: true, recentBlockhash: admin!.publicKey.toBase58(), programId }).transaction, admin!);
    print(await reader.getMerchantAccount(merchant));
  } else if (command === "deactivate-merchant") {
    const merchant = wallet(0, process.env.MERCHANT_WALLET);
    await send(buildSetMerchantActive({ admin: admin!.publicKey, merchant, active: false, recentBlockhash: admin!.publicKey.toBase58(), programId }).transaction, admin!);
    print(await reader.getMerchantAccount(merchant));
  } else if (command === "mark-overdue") {
    const customer = wallet(0);
    const purchaseId = Buffer.from(args[1] ?? "", "hex");
    const latest = await connection.getLatestBlockhash("confirmed");
    await send(buildMarkOverdue({ caller: admin!.publicKey, customer, purchaseId, recentBlockhash: latest.blockhash, programId }).transaction, admin!);
    print({ purchase: await reader.getPurchaseRecord(customer, purchaseId), credit: await reader.getCreditAccount(customer) });
  } else if (command === "set-limit") {
    const customer = wallet(0);
    await send(buildSetCreditLimit({ admin: admin!.publicKey, customer, newLimit: amount(1), recentBlockhash: admin!.publicKey.toBase58(), programId }).transaction, admin!);
    print(await reader.getCreditAccount(customer));
  } else if (command === "create-credit") {
    const customer = readKeypair("CUSTOMER_KEYPAIR");
    const latest = await connection.getLatestBlockhash("confirmed");
    await send(buildCreateCustomerCredit(customer.publicKey, latest.blockhash, programId).transaction, customer);
    print(await reader.getCreditAccount(customer.publicKey));
  } else if (command === "buy") {
    const customer = readKeypair("CUSTOMER_KEYPAIR");
    const merchant = new PublicKey(required("MERCHANT_WALLET"));
    const latest = await connection.getLatestBlockhash("confirmed");
    const built = buildAuthorizePurchase({ customer: customer.publicKey, merchant, settlementMint, amount: amount(0), recentBlockhash: latest.blockhash, programId });
    await send(built.transaction, customer);
    print({ purchaseId: Buffer.from(built.purchaseId!).toString("hex"), purchase: await reader.getPurchaseRecord(customer.publicKey, built.purchaseId!) });
  } else if (command === "repay") {
    const customer = readKeypair("CUSTOMER_KEYPAIR");
    const purchaseId = Buffer.from(args[0] ?? "", "hex");
    const latest = await connection.getLatestBlockhash("confirmed");
    const built = buildRepayPurchase({ customer: customer.publicKey, settlementMint, amount: amount(1), purchaseId, recentBlockhash: latest.blockhash, programId });
    await send(built.transaction, customer);
    print({ purchase: await reader.getPurchaseRecord(customer.publicKey, purchaseId), credit: await reader.getCreditAccount(customer.publicKey) });
  } else if (command === "status") {
    const pool = await reader.getPoolConfig();
    const vaultBalance = await reader.getVaultBalance();
    const withdrawable = vaultBalance > pool.minimum_liquidity_reserve ? vaultBalance - pool.minimum_liquidity_reserve : 0n;
    print({ pool, vaultBalance, reserve: pool.minimum_liquidity_reserve, withdrawable });
  } else {
    throw new Error("Usage: admin.ts init-pool period reserve | deposit amount | register-merchant | activate-merchant wallet | deactivate-merchant wallet | set-limit customer limit | mark-overdue customer wallet purchase_id_hex | withdraw amount | status");
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Admin command failed"); process.exitCode = 1; });
