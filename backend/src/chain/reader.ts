import { Connection, PublicKey } from "@solana/web3.js";
import type { CustomerCreditAccount, MerchantAccount, PoolConfig } from "./contract.js";
import type { PendingOrder, PurchaseState } from "../services/purchase-store.js";

export interface ChainReader {
  getVaultBalance(): Promise<bigint>;
  getCreditAccount(customer: PublicKey): Promise<CustomerCreditAccount | null>;
  getPoolConfig(): Promise<PoolConfig>;
  getMerchantAccount(merchant: PublicKey): Promise<MerchantAccount | null>;
  confirmPurchase(signature: string, order: PendingOrder): Promise<PurchaseState>;
  findPendingOrderReference(signature: string, orders: PendingOrder[]): Promise<string | null>;
}

export class MockChainReader implements ChainReader {
  constructor(
    private readonly credit: CustomerCreditAccount | null = {
      owner: "11111111111111111111111111111111",
      credit_limit: 1_000n,
      used_credit: 0n,
    },
    private readonly vaultBalance = 1_000_000n,
  ) {}

  async getCreditAccount(_customer: PublicKey) { return this.credit; }
  async getVaultBalance() { return this.vaultBalance; }
  async getPoolConfig() { return { admin: "11111111111111111111111111111111", vault: "11111111111111111111111111111111", repayment_period_seconds: 30n * 24n * 60n * 60n }; }
  async getMerchantAccount(_merchant: PublicKey) { return { owner: "11111111111111111111111111111111", active: true }; }
  async confirmPurchase(_signature: string, order: PendingOrder): Promise<PurchaseState> {
    return { purchaseId: order.purchaseId, signature: _signature, customer: order.customer, merchant: order.merchant, originalAmount: order.amount, outstandingDebt: order.amount, amountRepaid: "0", dueAt: String(order.createdAt + 30 * 24 * 60 * 60), status: "Outstanding" };
  }
  async findPendingOrderReference(_signature: string, orders: PendingOrder[]) { return orders[0]?.reference ?? null; }
}

export class RealChainReader implements ChainReader {
  constructor(private readonly connection: Connection, private readonly programId: PublicKey, private readonly poolAddress: PublicKey) {}
  async getVaultBalance(): Promise<bigint> { throw new Error("Real vault balance decoding requires the published program IDL"); }
  async getCreditAccount(_customer: PublicKey): Promise<CustomerCreditAccount | null> { throw new Error("Real chain reader requires the published program IDL"); }
  async getPoolConfig(): Promise<PoolConfig> { throw new Error("Real chain reader requires the published program IDL"); }
  async getMerchantAccount(_merchant: PublicKey): Promise<MerchantAccount | null> { throw new Error("Real chain reader requires the published program IDL"); }
  async confirmPurchase(signature: string, order: PendingOrder): Promise<PurchaseState> {
    const transaction = await this.getValidTransaction(signature);
    const accountKeys = transaction.transaction.message.accountKeys.map((account) => account.pubkey.toBase58());
    if (!accountKeys.includes(order.reference)) throw new Error("Transaction does not contain the order reference");
    throw new Error("Real purchase record decoding requires the published program IDL");
  }
  async findPendingOrderReference(signature: string, orders: PendingOrder[]) {
    const transaction = await this.getValidTransaction(signature);
    const accountKeys = transaction.transaction.message.accountKeys.map((account) => account.pubkey.toBase58());
    return orders.find((order) => accountKeys.includes(order.reference))?.reference ?? null;
  }
  private async getValidTransaction(signature: string) {
    const transaction = await this.connection.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    if (!transaction || transaction.meta?.err) throw new Error("Transaction failed or was not found");
    const hasProgramInstruction = transaction.transaction.message.instructions.some((instruction) => "programId" in instruction && instruction.programId.equals(this.programId));
    if (!hasProgramInstruction) throw new Error("Transaction does not call the BNPL program");
    return transaction;
  }
}
