import { randomBytes } from "node:crypto";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const MOCK_BLOCKHASH = new PublicKey("SysvarRecentB1ockHashes11111111111111111111").toBase58();

export interface UnsignedTransaction {
  transaction: Transaction;
  purchaseId?: Uint8Array;
}

function baseTransaction(customer: PublicKey): Transaction {
  return new Transaction({ feePayer: customer, recentBlockhash: MOCK_BLOCKHASH });
}

function instruction(name: string, customer: PublicKey, programId: PublicKey, data: Uint8Array) {
  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: customer, isSigner: true, isWritable: true }],
    data: Buffer.concat([Buffer.from(name), Buffer.from(":"), Buffer.from(data)]),
  });
}

export function buildCreateCustomerCredit(customer: PublicKey, programId = SystemProgram.programId): UnsignedTransaction {
  return { transaction: baseTransaction(customer).add(instruction("create_customer_credit", customer, programId, new Uint8Array())) };
}

export function buildAuthorizePurchase(customer: PublicKey, amount: bigint, programId = SystemProgram.programId): UnsignedTransaction {
  if (amount <= 0n || amount > 18_446_744_073_709_551_615n) throw new Error("amount must fit u64");
  const purchaseId = randomBytes(16);
  const data = Buffer.alloc(24);
  data.writeBigUInt64LE(amount, 0);
  Buffer.from(purchaseId).copy(data, 8);
  return { transaction: baseTransaction(customer).add(instruction("authorize_purchase", customer, programId, data)), purchaseId };
}

export function buildRepayPurchase(customer: PublicKey, amount: bigint, programId = SystemProgram.programId): UnsignedTransaction {
  if (amount <= 0n || amount > 18_446_744_073_709_551_615n) throw new Error("amount must fit u64");
  const data = Buffer.alloc(8);
  data.writeBigUInt64LE(amount, 0);
  return { transaction: baseTransaction(customer).add(instruction("repay_purchase", customer, programId, data)) };
}

export function deriveMerchantTokenAccount(merchant: PublicKey, settlementMint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [merchant.toBytes(), TOKEN_PROGRAM_ID.toBytes(), settlementMint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

export function validateMerchantTokenAccount(merchantTokenAccount: PublicKey, merchant: PublicKey, settlementMint: PublicKey): boolean {
  return merchantTokenAccount.equals(deriveMerchantTokenAccount(merchant, settlementMint));
}
