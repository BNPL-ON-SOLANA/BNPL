import { randomBytes } from "node:crypto";
import { PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY, Transaction, TransactionInstruction } from "@solana/web3.js";
import { PROGRAM_ID } from "./contract.js";
import { findAssociatedTokenAddress, findCreditPda, findMerchantPda, findPoolPda, findPurchasePda, findProgramDataAddress, findVaultAta, TOKEN_PROGRAM_ID, instructionDiscriminator } from "./pda.js";

export interface UnsignedTransaction { transaction: Transaction; purchaseId?: Uint8Array; }
export interface AuthorizePurchaseArgs { customer: PublicKey; merchant: PublicKey; settlementMint: PublicKey; amount: bigint; recentBlockhash: string; reference?: PublicKey; purchaseId?: Uint8Array; programId?: PublicKey; }
export interface RepayPurchaseArgs { customer: PublicKey; settlementMint: PublicKey; amount: bigint; purchaseId: Uint8Array; recentBlockhash: string; programId?: PublicKey; }
export interface InitializePoolArgs { admin: PublicKey; settlementMint: PublicKey; repaymentPeriodSeconds: bigint; minimumLiquidityReserve: bigint; recentBlockhash: string; programId?: PublicKey; }
export interface DepositLiquidityArgs { provider: PublicKey; settlementMint: PublicKey; amount: bigint; recentBlockhash: string; programId?: PublicKey; }
export interface WithdrawLiquidityArgs { admin: PublicKey; settlementMint: PublicKey; amount: bigint; recentBlockhash: string; programId?: PublicKey; }
export interface RegisterMerchantArgs { merchant: PublicKey; recentBlockhash: string; programId?: PublicKey; }
export interface SetMerchantActiveArgs { admin: PublicKey; merchant: PublicKey; active: boolean; recentBlockhash: string; programId?: PublicKey; }
export interface SetCreditLimitArgs { admin: PublicKey; customer: PublicKey; newLimit: bigint; recentBlockhash: string; programId?: PublicKey; }
export interface MarkOverdueArgs { caller: PublicKey; customer: PublicKey; purchaseId: Uint8Array; recentBlockhash: string; programId?: PublicKey; }

const U64_MAX = 18_446_744_073_709_551_615n;
const MOCK_BLOCKHASH = new PublicKey("SysvarRecentB1ockHashes11111111111111111111").toBase58();

function checkedU64(value: bigint) { if (value < 0n || value > U64_MAX) throw new Error("amount must fit u64"); }
function baseTransaction(customer: PublicKey, recentBlockhash = MOCK_BLOCKHASH) { return new Transaction({ feePayer: customer, recentBlockhash }); }
function data(name: string, args: Buffer = Buffer.alloc(0)) { return Buffer.concat([instructionDiscriminator(name), args]); }
function account(pubkey: PublicKey, isSigner = false, isWritable = false) { return { pubkey, isSigner, isWritable }; }
function u64(value: bigint) { checkedU64(value); const output = Buffer.alloc(8); output.writeBigUInt64LE(value); return output; }

export function buildCreateCustomerCredit(customer: PublicKey, recentBlockhash = MOCK_BLOCKHASH, programId = new PublicKey(PROGRAM_ID)): UnsignedTransaction {
  const keys = [account(customer, true, true), account(findCreditPda(customer, programId), false, true), account(SystemProgram.programId)];
  return { transaction: baseTransaction(customer, recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("create_customer_credit") })) };
}

export function buildAuthorizePurchase(args: AuthorizePurchaseArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const purchaseId = args.purchaseId ?? randomBytes(16);
  if (purchaseId.length !== 16) throw new Error("purchase_id must contain 16 bytes");
  const pool = findPoolPda(programId);
  const keys = [
    account(args.customer, true, true), account(pool), account(findCreditPda(args.customer, programId), false, true), account(args.merchant), account(findMerchantPda(args.merchant, programId)),
    account(findPurchasePda(args.customer, purchaseId, programId), false, true), account(findVaultAta(args.settlementMint, programId), false, true), account(findAssociatedTokenAddress(args.merchant, args.settlementMint), false, true), account(args.settlementMint), account(SYSVAR_CLOCK_PUBKEY), account(SystemProgram.programId), account(TOKEN_PROGRAM_ID),
  ];
  if (args.reference) keys.push(account(args.reference));
  const instructionData = data("authorize_purchase", Buffer.concat([u64(args.amount), Buffer.from(purchaseId)]));
  return { transaction: baseTransaction(args.customer, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: instructionData })), purchaseId };
}

export function buildRepayPurchase(args: RepayPurchaseArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  if (args.purchaseId.length !== 16) throw new Error("purchase_id must contain 16 bytes");
  const keys = [account(args.customer, true), account(findPoolPda(programId)), account(findCreditPda(args.customer, programId), false, true), account(findPurchasePda(args.customer, args.purchaseId, programId), false, true), account(findAssociatedTokenAddress(args.customer, args.settlementMint), false, true), account(findVaultAta(args.settlementMint, programId), false, true), account(args.settlementMint), account(TOKEN_PROGRAM_ID)];
  const instructionData = data("repay_purchase", Buffer.concat([u64(args.amount), Buffer.from(args.purchaseId)]));
  return { transaction: baseTransaction(args.customer, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: instructionData })) };
}

export function deriveMerchantTokenAccount(merchant: PublicKey, settlementMint: PublicKey) { return findAssociatedTokenAddress(merchant, settlementMint); }
export function validateMerchantTokenAccount(merchantTokenAccount: PublicKey, merchant: PublicKey, settlementMint: PublicKey) { return merchantTokenAccount.equals(deriveMerchantTokenAccount(merchant, settlementMint)); }

export function buildInitializePool(args: InitializePoolArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const pool = findPoolPda(programId);
  const keys = [account(args.admin, true, true), account(pool, false, true), account(args.settlementMint), account(findVaultAta(args.settlementMint, programId), false, true), account(SystemProgram.programId), account(TOKEN_PROGRAM_ID), account(new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")), account(findProgramDataAddress(programId))];
  const seconds = Buffer.alloc(8); seconds.writeBigInt64LE(args.repaymentPeriodSeconds);
  const instructionData = data("initialize_pool", Buffer.concat([seconds, u64(args.minimumLiquidityReserve)]));
  return { transaction: baseTransaction(args.admin, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: instructionData })) };
}

export function buildDepositLiquidity(args: DepositLiquidityArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const keys = [account(args.provider, true), account(findPoolPda(programId)), account(findVaultAta(args.settlementMint, programId), false, true), account(findAssociatedTokenAddress(args.provider, args.settlementMint), false, true), account(args.settlementMint), account(TOKEN_PROGRAM_ID)];
  return { transaction: baseTransaction(args.provider, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("deposit_liquidity", u64(args.amount)) })) };
}

export function buildWithdrawLiquidity(args: WithdrawLiquidityArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const keys = [account(args.admin, true), account(findPoolPda(programId)), account(findVaultAta(args.settlementMint, programId), false, true), account(findAssociatedTokenAddress(args.admin, args.settlementMint), false, true), account(args.settlementMint), account(TOKEN_PROGRAM_ID)];
  return { transaction: baseTransaction(args.admin, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("withdraw_liquidity", u64(args.amount)) })) };
}

export function buildRegisterMerchant(args: RegisterMerchantArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const keys = [account(args.merchant, true, true), account(findMerchantPda(args.merchant, programId), false, true), account(SystemProgram.programId)];
  return { transaction: baseTransaction(args.merchant, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("register_merchant") })) };
}

export function buildSetMerchantActive(args: SetMerchantActiveArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const keys = [account(args.admin, true), account(findPoolPda(programId)), account(args.merchant), account(findMerchantPda(args.merchant, programId), false, true)];
  return { transaction: baseTransaction(args.admin, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("set_merchant_active", Buffer.from([args.active ? 1 : 0])) })) };
}

export function buildSetCreditLimit(args: SetCreditLimitArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  const keys = [account(args.admin, true), account(findPoolPda(programId)), account(args.customer), account(findCreditPda(args.customer, programId), false, true)];
  return { transaction: baseTransaction(args.admin, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("set_credit_limit", u64(args.newLimit)) })) };
}

export function buildMarkOverdue(args: MarkOverdueArgs): UnsignedTransaction {
  const programId = args.programId ?? new PublicKey(PROGRAM_ID);
  if (args.purchaseId.length !== 16) throw new Error("purchase_id must contain 16 bytes");
  const keys = [
    account(args.caller, true),
    account(args.customer),
    account(findCreditPda(args.customer, programId), false, true),
    account(findPurchasePda(args.customer, args.purchaseId, programId), false, true),
    account(SYSVAR_CLOCK_PUBKEY),
  ];
  return { transaction: baseTransaction(args.caller, args.recentBlockhash).add(new TransactionInstruction({ programId, keys, data: data("mark_overdue", Buffer.from(args.purchaseId)) })) };
}
