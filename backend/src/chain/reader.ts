import { Connection, PublicKey } from "@solana/web3.js";
import type { CustomerCreditAccount, MerchantAccount, PoolConfig } from "./contract.js";
import type { PendingOrder, PurchaseState } from "../services/purchase-store.js";
import { ApiError } from "../errors/api-error.js";

export interface ChainReader {
  getVaultBalance(): Promise<bigint>;
  getCreditAccount(customer: PublicKey): Promise<CustomerCreditAccount | null>;
  getPoolConfig(): Promise<PoolConfig>;
  getMerchantAccount(merchant: PublicKey): Promise<MerchantAccount | null>;
  confirmPurchase(signature: string, order: PendingOrder): Promise<PurchaseState>;
  findPendingOrderReference(signature: string, orders: PendingOrder[]): Promise<string | null>;
}

export class MockChainReader implements ChainReader {
  private readonly usedCreditByCustomer = new Map<string, bigint>();
  constructor(
    private readonly credit: CustomerCreditAccount | null = {
      owner: "11111111111111111111111111111111",
      credit_limit: 1_000n,
      used_credit: 0n,
      overdue_count: 0,
      bump: 0,
    },
    private readonly vaultBalance = 1_000_000n,
  ) {}

  async getCreditAccount(customer: PublicKey) {
    if (!this.credit) return null;
    return { ...this.credit, used_credit: this.usedCreditByCustomer.get(customer.toBase58()) ?? this.credit.used_credit };
  }
  async getVaultBalance() { return this.vaultBalance; }
  async getPoolConfig() { return { admin: "11111111111111111111111111111111", settlement_mint: "11111111111111111111111111111111", vault_token_account: "11111111111111111111111111111111", repayment_period_seconds: 30n * 24n * 60n * 60n, minimum_liquidity_reserve: 0n, bump: 0 }; }
  async getMerchantAccount(_merchant: PublicKey) { return { owner: "11111111111111111111111111111111", active: true, bump: 0 }; }
  async confirmPurchase(_signature: string, order: PendingOrder): Promise<PurchaseState> {
    const customer = order.customer;
    this.usedCreditByCustomer.set(customer, (this.usedCreditByCustomer.get(customer) ?? this.credit?.used_credit ?? 0n) + BigInt(order.amount));
    return { purchaseId: order.purchaseId, signature: _signature, customer: order.customer, merchant: order.merchant, originalAmount: order.amount, outstandingDebt: order.amount, amountRepaid: "0", dueAt: String(order.createdAt + 30 * 24 * 60 * 60), status: "Outstanding" };
  }
  async findPendingOrderReference(_signature: string, orders: PendingOrder[]) { return orders[0]?.reference ?? null; }
}

export class RealChainReader implements ChainReader {
  constructor(private readonly connection: Connection, private readonly programId: PublicKey, private readonly poolAddress: PublicKey) {}
  async getVaultBalance(): Promise<bigint> { throw new ApiError(501, "IDL_NOT_READY", "Real vault balance decoding requires the published program IDL"); }
  async getCreditAccount(_customer: PublicKey): Promise<CustomerCreditAccount | null> { throw new ApiError(501, "IDL_NOT_READY", "Real credit decoding requires the published program IDL"); }
  async getPoolConfig(): Promise<PoolConfig> { throw new ApiError(501, "IDL_NOT_READY", "Real pool decoding requires the published program IDL"); }
  async getMerchantAccount(_merchant: PublicKey): Promise<MerchantAccount | null> { throw new ApiError(501, "IDL_NOT_READY", "Real merchant decoding requires the published program IDL"); }
  async confirmPurchase(signature: string, order: PendingOrder): Promise<PurchaseState> {
    const transaction = await this.getValidTransaction(signature);
    const accountKeys = transaction.transaction.message.accountKeys.map((account) => account.pubkey.toBase58());
    if (!accountKeys.includes(order.reference)) throw new ApiError(422, "REFERENCE_MISSING", "Transaction does not contain the order reference");
    if (accountKeys[0] !== order.customer) throw new ApiError(422, "SIGNER_MISMATCH", "Transaction fee payer does not match the customer");
    throw new ApiError(501, "IDL_NOT_READY", "Real purchase record decoding requires the published program IDL");
  }
  async findPendingOrderReference(signature: string, orders: PendingOrder[]) {
    const transaction = await this.getValidTransaction(signature);
    const accountKeys = transaction.transaction.message.accountKeys.map((account) => account.pubkey.toBase58());
    const order = orders.find((candidate) => accountKeys.includes(candidate.reference));
    if (!order) throw new ApiError(422, "REFERENCE_MISSING", "Transaction does not contain a pending order reference");
    if (accountKeys[0] !== order.customer) throw new ApiError(422, "SIGNER_MISMATCH", "Transaction fee payer does not match the customer");
    return order.reference;
  }
  private async getValidTransaction(signature: string) {
    let transaction;
    try {
      transaction = await this.connection.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    } catch {
      throw new ApiError(502, "RPC_ERROR", "Unable to fetch transaction from RPC");
    }
    if (!transaction) throw new ApiError(404, "TX_NOT_FOUND", "Transaction was not found");
    if (transaction.meta?.err) throw new ApiError(422, "TX_FAILED", "Transaction failed on chain");
    const hasProgramInstruction = transaction.transaction.message.instructions.some((instruction) => "programId" in instruction && instruction.programId.equals(this.programId));
    if (!hasProgramInstruction) throw new ApiError(422, "WRONG_PROGRAM", "Transaction does not call the BNPL program");
    return transaction;
  }
}
