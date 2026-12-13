import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildAuthorizePurchase,
  buildCreateCustomerCredit,
  buildInitializePool,
  buildMarkOverdue,
  buildRegisterMerchant,
  buildRepayPurchase,
  buildSetCreditLimit,
  buildSetMerchantActive,
} from "../src/chain/builders.js";
import { errorCodes } from "../src/chain/contract.js";
import { DEVNET_GENESIS_HASH } from "../src/config/admin-network.js";
import { RealChainReader } from "../src/chain/reader.js";
import {
  findAssociatedTokenAddress,
  findPoolPda,
  findProgramDataAddress,
  findVaultAta,
} from "../src/chain/pda.js";
import {
  assertUpgradeableLoaderOwner,
  decodeProgramAccount,
  decodeProgramDataAccount,
} from "../src/chain/deployed-program.js";

const requiredEnvironment = [
  "RPC_URL",
  "PROGRAM_ID",
  "SETTLEMENT_MINT",
  "MERCHANT_WALLET",
  "ADMIN_KEYPAIR",
  "MERCHANT_KEYPAIR",
  "CUSTOMER_KEYPAIR",
] as const;

interface TestContext {
  connection: import("@solana/web3.js").Connection;
  programId: PublicKey;
  mint: PublicKey;
  merchant: PublicKey;
  admin: Keypair;
  merchantSigner: Keypair;
  customer: Keypair;
  reader: RealChainReader;
  programDataAuthority: PublicKey | null;
  initialCreditLimit: bigint | null;
  initialMerchantActive: boolean | null;
  createdCreditAccount: boolean;
}

interface CaseResult {
  name: string;
  status: "PASS" | "FAIL" | "SKIP";
  signatures: string[];
  note?: string;
}

let context: TestContext | undefined;
let currentSignatures: string[] | undefined;
const caseResults: CaseResult[] = [];
const openPurchases = new Map<string, Uint8Array>();

function ctx(): TestContext {
  if (!context) throw new Error("Devnet test setup did not complete");
  return context;
}

function required(name: (typeof requiredEnvironment)[number]): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function readKeypair(name: "ADMIN_KEYPAIR" | "MERCHANT_KEYPAIR" | "CUSTOMER_KEYPAIR"): Keypair {
  const path = required(name);
  try {
    const secret = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!Array.isArray(secret) || !secret.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
      throw new Error("expected a byte array");
    }
    return Keypair.fromSecretKey(Uint8Array.from(secret));
  } catch (error) {
    throw new Error(`${name} must point to a readable keypair file: ${error instanceof Error ? error.message : "invalid keypair"}`);
  }
}

function extractCustomErrorCode(value: unknown): number | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if ("Custom" in value && typeof value.Custom === "number") return value.Custom;
  for (const nested of Object.values(value)) {
    const code = extractCustomErrorCode(nested);
    if (code !== undefined) return code;
  }
  return undefined;
}

function codeFromLogs(logs: string[] | null | undefined, transactionError: unknown): number | undefined {
  const message = logs?.join("\n") ?? "";
  const anchorError = /Error Number:\s*(\d+)/.exec(message);
  return anchorError ? Number(anchorError[1]) : extractCustomErrorCode(transactionError);
}

async function submit(
  transaction: Transaction,
  signer: Keypair,
  expectedErrorCode?: number,
): Promise<string> {
  const { connection } = ctx();
  const latest = await connection.getLatestBlockhash("confirmed");
  transaction.feePayer = signer.publicKey;
  transaction.recentBlockhash = latest.blockhash;
  transaction.partialSign(signer);
  const signature = await connection.sendRawTransaction(transaction.serialize(), {
    skipPreflight: expectedErrorCode !== undefined,
    preflightCommitment: "confirmed",
  });
  currentSignatures?.push(signature);
  const confirmation = await connection.confirmTransaction({
    signature,
    blockhash: latest.blockhash,
    lastValidBlockHeight: latest.lastValidBlockHeight,
  }, "confirmed");
  const failed = confirmation.value.err !== null;
  if (expectedErrorCode === undefined && failed) {
    const parsed = await connection.getParsedTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    throw new Error(`Transaction ${signature} failed: ${JSON.stringify(parsed?.meta?.logMessages ?? confirmation.value.err)}`);
  }
  if (expectedErrorCode !== undefined) {
    if (!failed) throw new Error(`Expected program error ${expectedErrorCode}, but transaction ${signature} succeeded`);
    const parsed = await connection.getParsedTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    const actualCode = codeFromLogs(parsed?.meta?.logMessages, confirmation.value.err);
    if (actualCode !== expectedErrorCode) {
      throw new Error(`Expected program error ${expectedErrorCode}, got ${actualCode ?? "unknown"} in ${JSON.stringify(parsed?.meta?.logMessages ?? confirmation.value.err)}`);
    }
  }
  return signature;
}

async function runCase(name: string, action: () => Promise<string | string[] | void>): Promise<void> {
  currentSignatures = [];
  try {
    const result = await action();
    const explicit = typeof result === "string" ? [result] : result ?? [];
    caseResults.push({ name, status: "PASS", signatures: [...new Set([...currentSignatures, ...explicit])] });
  } catch (error) {
    caseResults.push({
      name,
      status: "FAIL",
      signatures: currentSignatures,
      note: error instanceof Error ? error.message : "Unknown failure",
    });
    throw error;
  } finally {
    currentSignatures = undefined;
  }
}

function purchaseId(): Uint8Array {
  return randomBytes(16);
}

async function tokenBalance(address: PublicKey, label: string): Promise<bigint> {
  try {
    return BigInt((await ctx().connection.getTokenAccountBalance(address, "confirmed")).value.amount);
  } catch {
    throw new Error(`${label} settlement token account is missing or unreadable. Fund the account for mint ${ctx().mint.toBase58()}.`);
  }
}

async function requirePurchaseFunds(amount: bigint): Promise<void> {
  const { customer, merchant, mint, programId } = ctx();
  const customerAta = findAssociatedTokenAddress(customer.publicKey, mint);
  const merchantAta = findAssociatedTokenAddress(merchant, mint);
  const customerAmount = await tokenBalance(customerAta, "Customer");
  if (customerAmount < amount) {
    throw new Error(`Customer lacks settlement tokens: needs ${amount} base units, has ${customerAmount}. Fund ${customer.publicKey.toBase58()} for mint ${mint.toBase58()}.`);
  }
  const vaultAmount = await tokenBalance(findVaultAta(mint, programId), "Vault");
  if (vaultAmount < amount) {
    throw new Error(`Vault lacks liquidity: needs ${amount} base units, has ${vaultAmount}. Deposit settlement tokens into the pool vault.`);
  }
  await tokenBalance(merchantAta, "Merchant");
}

async function setMerchantActive(active: boolean): Promise<string> {
  const { admin, merchant, programId, connection } = ctx();
  const latest = await connection.getLatestBlockhash("confirmed");
  return submit(buildSetMerchantActive({
    admin: admin.publicKey,
    merchant,
    active,
    recentBlockhash: latest.blockhash,
    programId,
  }).transaction, admin);
}

async function authorize(amount: bigint, id: Uint8Array): Promise<string> {
  const { customer, merchant, mint, programId, connection } = ctx();
  const latest = await connection.getLatestBlockhash("confirmed");
  const built = buildAuthorizePurchase({
    customer: customer.publicKey,
    merchant,
    settlementMint: mint,
    amount,
    purchaseId: id,
    recentBlockhash: latest.blockhash,
    programId,
  });
  const signature = await submit(built.transaction, customer);
  openPurchases.set(Buffer.from(id).toString("hex"), id);
  return signature;
}

async function repay(id: Uint8Array, amount: bigint): Promise<string> {
  const { customer, mint, programId, connection } = ctx();
  const latest = await connection.getLatestBlockhash("confirmed");
  const signature = await submit(buildRepayPurchase({
    customer: customer.publicKey,
    settlementMint: mint,
    amount,
    purchaseId: id,
    recentBlockhash: latest.blockhash,
    programId,
  }).transaction, customer);
  const purchase = await ctx().reader.getPurchaseRecord(customer.publicKey, id);
  if (purchase.outstanding_debt === 0n) openPurchases.delete(Buffer.from(id).toString("hex"));
  return signature;
}

async function assertProgramError(transaction: Transaction, signer: Keypair, code: number): Promise<void> {
  await submit(transaction, signer, code);
}

function printSummary(): void {
  console.log("\nDevnet test results");
  console.log("| Case | Result | Transaction signature | Explorer | Details |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const result of caseResults) {
    const signature = result.signatures.join(", ") || "none";
    const explorer = result.signatures.map((value) => `https://explorer.solana.com/tx/${value}?cluster=devnet`).join("<br>") || "none";
    console.log(`| ${result.name} | ${result.status} | ${signature} | ${explorer} | ${result.note ?? ""} |`);
  }
}

describe("BNPL devnet integration", () => {
  beforeAll(async () => {
    const missing = requiredEnvironment.filter((name) => !process.env[name]);
    if (missing.length) {
      throw new Error(`Devnet suite not started. Set these required environment variables: ${missing.join(", ")}`);
    }
    const env = {
      rpcUrl: required("RPC_URL"),
      programId: new PublicKey(required("PROGRAM_ID")),
      mint: new PublicKey(required("SETTLEMENT_MINT")),
      merchant: new PublicKey(required("MERCHANT_WALLET")),
      admin: readKeypair("ADMIN_KEYPAIR"),
      merchantSigner: readKeypair("MERCHANT_KEYPAIR"),
      customer: readKeypair("CUSTOMER_KEYPAIR"),
    };
    const connection = new Connection(env.rpcUrl, "confirmed");
    const genesisHash = await connection.getGenesisHash();
    if (genesisHash !== DEVNET_GENESIS_HASH) {
      throw new Error(`Refusing devnet tests because RPC_URL has unexpected genesis hash ${genesisHash}`);
    }
    if (!env.merchant.equals(env.merchantSigner.publicKey)) {
      throw new Error("MERCHANT_WALLET must match the public key in MERCHANT_KEYPAIR");
    }
    const reader = new RealChainReader(connection, env.programId, findPoolPda(env.programId));
    context = {
      ...env,
      connection,
      reader,
      programDataAuthority: null,
      initialCreditLimit: null,
      initialMerchantActive: null,
      createdCreditAccount: false,
    };
  }, 30_000);

  afterAll(async () => {
    if (!context) {
      printSummary();
      return;
    }
    for (const [key, id] of openPurchases) {
      try {
        const record = await context.reader.getPurchaseRecord(context.customer.publicKey, id);
        if (record.outstanding_debt > 0n) {
          currentSignatures = [];
          await repay(id, record.outstanding_debt);
          caseResults.push({ name: `cleanup purchase ${key}`, status: "PASS", signatures: currentSignatures });
        }
      } catch (error) {
        caseResults.push({
          name: `cleanup purchase ${key}`,
          status: "FAIL",
          signatures: currentSignatures ?? [],
          note: error instanceof Error ? error.message : "Unable to repay outstanding purchase",
        });
      } finally {
        currentSignatures = undefined;
      }
    }
    try {
      const merchant = await context.reader.getMerchantAccount(context.merchant);
      if (merchant && context.initialMerchantActive !== null && merchant.active !== context.initialMerchantActive) {
        currentSignatures = [];
        await setMerchantActive(context.initialMerchantActive);
        caseResults.push({ name: "restore merchant status", status: "PASS", signatures: currentSignatures });
      }
      const credit = await context.reader.getCreditAccount(context.customer.publicKey);
      if (credit) {
        const limit = context.initialCreditLimit ?? 0n;
        if (credit.credit_limit !== limit && credit.used_credit <= limit) {
          currentSignatures = [];
          const latest = await context.connection.getLatestBlockhash("confirmed");
          await submit(buildSetCreditLimit({
            admin: context.admin.publicKey,
            customer: context.customer.publicKey,
            newLimit: limit,
            recentBlockhash: latest.blockhash,
            programId: context.programId,
          }).transaction, context.admin);
          caseResults.push({ name: "restore customer credit limit", status: "PASS", signatures: currentSignatures });
        }
      }
    } catch (error) {
      caseResults.push({
        name: "restore test setup",
        status: "FAIL",
        signatures: currentSignatures ?? [],
        note: error instanceof Error ? error.message : "Unable to restore test setup",
      });
    } finally {
      currentSignatures = undefined;
      printSummary();
    }
  }, 60_000);

  it("1. program is executable under the upgradeable loader", async () => {
    await runCase("Program owner, authority and deployment slot", async () => {
      const { connection, programId } = ctx();
      const programInfo = await connection.getAccountInfo(programId, "confirmed");
      expect(programInfo?.executable).toBe(true);
      expect(programInfo).not.toBeNull();
      assertUpgradeableLoaderOwner(programInfo!.owner);
      const programDataAddress = decodeProgramAccount(Buffer.from(programInfo!.data));
      expect(programDataAddress.equals(findProgramDataAddress(programId))).toBe(true);
      const programDataInfo = await connection.getAccountInfo(programDataAddress, "confirmed");
      expect(programDataInfo).not.toBeNull();
      assertUpgradeableLoaderOwner(programDataInfo!.owner);
      const details = decodeProgramDataAccount(Buffer.from(programDataInfo!.data));
      ctx().programDataAuthority = details.upgradeAuthority;
      console.log(`Devnet program upgrade authority: ${details.upgradeAuthority?.toBase58() ?? "none"}`);
      console.log(`Devnet program last deployed slot: ${details.lastDeployedSlot}`);
    });
  });

  it("2. pool config matches the settlement mint and vault", async () => {
    await runCase("Pool config matches environment", async () => {
      const { connection, programId, mint, reader } = ctx();
      const poolAddress = findPoolPda(programId);
      const poolInfo = await connection.getAccountInfo(poolAddress, "confirmed");
      expect(poolInfo).not.toBeNull();
      expect(poolInfo!.owner.equals(programId)).toBe(true);
      const pool = await reader.getPoolConfig();
      expect(pool.settlement_mint).toBe(mint.toBase58());
      expect(pool.vault_token_account).toBe(findVaultAta(mint, programId).toBase58());
    });
  });

  it("3. customer credit exists and admin can set its limit", async () => {
    await runCase("Customer credit setup and admin limit", async () => {
      const { reader, customer, admin, programId, connection } = ctx();
      const pool = await reader.getPoolConfig();
      expect(pool.admin).toBe(admin.publicKey.toBase58());
      let credit = await reader.getCreditAccount(customer.publicKey);
      if (!credit) {
        const latest = await connection.getLatestBlockhash("confirmed");
        await submit(buildCreateCustomerCredit(customer.publicKey, latest.blockhash, programId).transaction, customer);
        ctx().createdCreditAccount = true;
        credit = await reader.getCreditAccount(customer.publicKey);
      }
      expect(credit).not.toBeNull();
      if (!ctx().createdCreditAccount) ctx().initialCreditLimit = credit!.credit_limit;
      if (credit!.overdue_count > 0) throw new Error("Customer has overdue debt. Repay and clear it before running devnet tests.");
      const limit = credit!.used_credit + 2n;
      const latest = await connection.getLatestBlockhash("confirmed");
      await submit(buildSetCreditLimit({
        admin: admin.publicKey,
        customer: customer.publicKey,
        newLimit: limit,
        recentBlockhash: latest.blockhash,
        programId,
      }).transaction, admin);
      expect((await reader.getCreditAccount(customer.publicKey))?.credit_limit).toBe(limit);
    });
  });

  it("4. merchant is registered and active", async () => {
    await runCase("Merchant registration and activation", async () => {
      const { reader, merchant, merchantSigner, programId, connection } = ctx();
      let account = await reader.getMerchantAccount(merchant);
      ctx().initialMerchantActive = account?.active ?? false;
      if (!account) {
        const latest = await connection.getLatestBlockhash("confirmed");
        await submit(buildRegisterMerchant({ merchant: merchantSigner.publicKey, recentBlockhash: latest.blockhash, programId }).transaction, merchantSigner);
        account = await reader.getMerchantAccount(merchant);
      }
      if (!account) throw new Error("Merchant registration did not create its on chain account");
      expect(account.owner).toBe(merchant.toBase58());
      if (!account.active) await setMerchantActive(true);
      expect((await reader.getMerchantAccount(merchant))?.active).toBe(true);
    });
  });

  it("5. purchase within the limit succeeds and is repaid", async () => {
    await runCase("Purchase within credit limit", async () => {
      const amount = 1n;
      await requirePurchaseFunds(amount);
      const { reader, customer } = ctx();
      const before = (await reader.getCreditAccount(customer.publicKey))!.used_credit;
      const id = purchaseId();
      await authorize(amount, id);
      const credit = await reader.getCreditAccount(customer.publicKey);
      const purchase = await reader.getPurchaseRecord(customer.publicKey, id);
      expect(credit!.used_credit).toBe(before + amount);
      expect(purchase.status).toBe("Outstanding");
      expect(purchase.outstanding_debt).toBe(amount);
      await repay(id, amount);
    });
  });

  it("6. purchase over the limit returns CreditLimitExceeded", async () => {
    await runCase("Credit limit rejection", async () => {
      await requirePurchaseFunds(1n);
      const { customer, merchant, mint, programId, connection } = ctx();
      const id = purchaseId();
      const latest = await connection.getLatestBlockhash("confirmed");
      const built = buildAuthorizePurchase({
        customer: customer.publicKey,
        merchant,
        settlementMint: mint,
        amount: 3n,
        purchaseId: id,
        recentBlockhash: latest.blockhash,
        programId,
      });
      await assertProgramError(built.transaction, customer, errorCodes.CreditLimitExceeded);
    });
  });

  it("7. reusing a purchase ID returns DuplicatePurchase", async () => {
    await runCase("Duplicate purchase ID rejection", async () => {
      const amount = 1n;
      await requirePurchaseFunds(amount);
      const { customer, merchant, mint, programId, connection } = ctx();
      const id = purchaseId();
      await authorize(amount, id);
      const latest = await connection.getLatestBlockhash("confirmed");
      const duplicate = buildAuthorizePurchase({
        customer: customer.publicKey,
        merchant,
        settlementMint: mint,
        amount,
        purchaseId: id,
        recentBlockhash: latest.blockhash,
        programId,
      });
      await assertProgramError(duplicate.transaction, customer, errorCodes.DuplicatePurchase);
      await repay(id, amount);
    });
  });

  it("8. non admin cannot set a credit limit", async () => {
    await runCase("Non admin credit limit update rejection", async () => {
      const { customer, programId, connection } = ctx();
      if (customer.publicKey.equals(ctx().admin.publicKey)) throw new Error("ADMIN_KEYPAIR and CUSTOMER_KEYPAIR must be different for this case");
      const latest = await connection.getLatestBlockhash("confirmed");
      const built = buildSetCreditLimit({
        admin: customer.publicKey,
        customer: customer.publicKey,
        newLimit: 2n,
        recentBlockhash: latest.blockhash,
        programId,
      });
      await assertProgramError(built.transaction, customer, errorCodes.UnauthorizedCreditLimitUpdate);
    });
  });

  it("9. inactive merchant cannot receive purchases and is reactivated", async () => {
    await runCase("Inactive merchant rejection and reactivation", async () => {
      const { customer, merchant, mint, programId, connection } = ctx();
      const amount = 1n;
      await tokenBalance(findAssociatedTokenAddress(merchant, mint), "Merchant");
      const id = purchaseId();
      await setMerchantActive(false);
      try {
        const latest = await connection.getLatestBlockhash("confirmed");
        const built = buildAuthorizePurchase({
          customer: customer.publicKey,
          merchant,
          settlementMint: mint,
          amount,
          purchaseId: id,
          recentBlockhash: latest.blockhash,
          programId,
        });
        await assertProgramError(built.transaction, customer, errorCodes.MerchantNotRegistered);
      } finally {
        await setMerchantActive(true);
      }
    });
  });

  it("10. partial and full repayment restore used credit", async () => {
    await runCase("Partial then full repayment", async () => {
      const amount = 2n;
      await requirePurchaseFunds(amount);
      const { reader, customer } = ctx();
      const before = (await reader.getCreditAccount(customer.publicKey))!.used_credit;
      const id = purchaseId();
      await authorize(amount, id);
      await repay(id, 1n);
      const partial = await reader.getPurchaseRecord(customer.publicKey, id);
      expect(partial.status).toBe("Outstanding");
      expect(partial.outstanding_debt).toBe(1n);
      await repay(id, 1n);
      const full = await reader.getPurchaseRecord(customer.publicKey, id);
      expect(full.status).toBe("Repaid");
      expect((await reader.getCreditAccount(customer.publicKey))!.used_credit).toBe(before);
    });
  });

  it("11. mark_overdue rejects a purchase that is not due", async () => {
    await runCase("Early overdue mark rejection", async () => {
      const amount = 1n;
      await requirePurchaseFunds(amount);
      const { reader, customer, admin, programId, connection } = ctx();
      const id = purchaseId();
      await authorize(amount, id);
      const latest = await connection.getLatestBlockhash("confirmed");
      const mark = buildMarkOverdue({
        caller: admin.publicKey,
        customer: customer.publicKey,
        purchaseId: id,
        recentBlockhash: latest.blockhash,
        programId,
      });
      await assertProgramError(mark.transaction, admin, errorCodes.PurchaseNotOverdue);
      await repay(id, amount);
      expect((await reader.getPurchaseRecord(customer.publicKey, id)).status).toBe("Repaid");
    });
  });

  it("12. pool initialization is reserved for the upgrade authority", async () => {
    const { admin, mint, programId, connection, programDataAuthority } = ctx();
    if (programDataAuthority?.equals(admin.publicKey)) {
      caseResults.push({
        name: "Upgrade authority pool initialization restriction",
        status: "SKIP",
        signatures: [],
        note: "Skipped because ADMIN_KEYPAIR is the program upgrade authority.",
      });
      return;
    }
    await runCase("Upgrade authority pool initialization restriction", async () => {
      const latest = await connection.getLatestBlockhash("confirmed");
      const initialize = buildInitializePool({
        admin: admin.publicKey,
        settlementMint: mint,
        repaymentPeriodSeconds: 86400n,
        minimumLiquidityReserve: 0n,
        recentBlockhash: latest.blockhash,
        programId,
      });
      await assertProgramError(initialize.transaction, admin, errorCodes.UnauthorizedPoolInitialization);
    });
  });
});
