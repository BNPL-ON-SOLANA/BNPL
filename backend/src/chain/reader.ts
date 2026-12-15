import { Connection, PublicKey } from "@solana/web3.js";
import type { CustomerCreditAccount, MerchantAccount, PoolConfig, PurchaseRecord } from "./contract.js";
import type { PendingOrder, PurchaseState } from "../services/purchase-store.js";
import { ApiError } from "../errors/api-error.js";
import { accountDiscriminator, decodeCustomerCreditAccount, decodeMerchantAccount, decodePoolConfig, decodePurchaseRecord, findCreditPda, findMerchantPda, findPoolPda, findPurchasePda } from "./pda.js";

export interface ChainReader {
  getVaultBalance(): Promise<bigint>;
  getCreditAccount(customer: PublicKey): Promise<CustomerCreditAccount | null>;
  getPoolConfig(): Promise<PoolConfig>;
  getMerchantAccount(merchant: PublicKey): Promise<MerchantAccount | null>;
  confirmPurchase(signature: string, order: PendingOrder): Promise<PurchaseState>;
  findPendingOrderReference(signature: string, orders: PendingOrder[]): Promise<string | null>;
  findSignatureForReference(reference: PublicKey): Promise<string | null>;
  listPurchaseRecords(customer: PublicKey): Promise<PurchaseRecord[]>;
  findPurchaseRecord(customer: PublicKey, purchaseId: Uint8Array): Promise<PurchaseRecord | null>;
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
  async getMerchantAccount(_merchant: PublicKey): Promise<MerchantAccount | null> { return { owner: "11111111111111111111111111111111", active: true, bump: 0 }; }
  async confirmPurchase(_signature: string, order: PendingOrder): Promise<PurchaseState> {
    const customer = order.customer;
    this.usedCreditByCustomer.set(customer, (this.usedCreditByCustomer.get(customer) ?? this.credit?.used_credit ?? 0n) + BigInt(order.amount));
    return { purchaseId: order.purchaseId, signature: _signature, customer: order.customer, merchant: order.merchant, originalAmount: order.amount, outstandingDebt: order.amount, amountRepaid: "0", dueAt: String(order.createdAt + 30 * 24 * 60 * 60), status: "Outstanding" };
  }
  async findPendingOrderReference(_signature: string, _orders: PendingOrder[]): Promise<string | null> { return null; }
  async findSignatureForReference(_reference: PublicKey): Promise<string | null> { return null; }
  async listPurchaseRecords(_customer: PublicKey): Promise<PurchaseRecord[]> { return []; }
  async findPurchaseRecord(_customer: PublicKey, _purchaseId: Uint8Array): Promise<PurchaseRecord | null> { return null; }
}

export class RealChainReader implements ChainReader {
  constructor(private readonly connection: Connection, private readonly programId: PublicKey, private readonly poolAddress: PublicKey) {}
  async getVaultBalance(): Promise<bigint> {
    const pool = await this.getPoolConfig();
    try {
      const balance = await this.connection.getTokenAccountBalance(new PublicKey(pool.vault_token_account));
      return BigInt(balance.value.amount);
    } catch {
      throw new ApiError(502, "RPC_ERROR", "Unable to read the pool vault balance");
    }
  }
  async getCreditAccount(customer: PublicKey): Promise<CustomerCreditAccount | null> {
    const info = await this.getAccountInfo(findCreditPda(customer, this.programId));
    return info ? decodeCustomerCreditAccount(info) : null;
  }
  async getPoolConfig(): Promise<PoolConfig> {
    const info = await this.getAccountInfo(findPoolPda(this.programId));
    if (!info) throw new ApiError(404, "POOL_NOT_FOUND", "Pool configuration does not exist");
    return decodePoolConfig(info);
  }
  async getMerchantAccount(merchant: PublicKey): Promise<MerchantAccount | null> {
    const info = await this.getAccountInfo(findMerchantPda(merchant, this.programId));
    return info ? decodeMerchantAccount(info) : null;
  }
  async getPurchaseRecord(customer: PublicKey, purchaseId: Uint8Array) {
    const info = await this.getAccountInfo(findPurchasePda(customer, purchaseId, this.programId));
    if (!info) throw new ApiError(404, "PURCHASE_NOT_FOUND", "Purchase record does not exist");
    return decodePurchaseRecord(info);
  }
  async findPurchaseRecord(customer: PublicKey, purchaseId: Uint8Array) {
    const info = await this.getAccountInfo(findPurchasePda(customer, purchaseId, this.programId));
    return info ? decodePurchaseRecord(info) : null;
  }
  async confirmPurchase(signature: string, order: PendingOrder): Promise<PurchaseState> {
    const transaction = await this.getValidTransaction(signature);
    const accountKeys = transaction.transaction.message.accountKeys.map((account) => account.pubkey.toBase58());
    if (!accountKeys.includes(order.reference)) throw new ApiError(422, "REFERENCE_MISSING", "Transaction does not contain the order reference");
    if (accountKeys[0] !== order.customer) throw new ApiError(422, "SIGNER_MISMATCH", "Transaction fee payer does not match the customer");
    const purchaseInfo = await this.getAccountInfo(findPurchasePda(new PublicKey(order.customer), Buffer.from(order.purchaseId, "hex"), this.programId));
    if (!purchaseInfo) throw new ApiError(404, "PURCHASE_NOT_FOUND", "Purchase record does not exist");
    const record = decodePurchaseRecord(purchaseInfo);
    if (record.customer !== order.customer || record.merchant !== order.merchant || record.original_amount !== BigInt(order.amount)) throw new ApiError(422, "ORDER_MISMATCH", "Purchase record does not match the pending order");
    return { purchaseId: order.purchaseId, signature, customer: record.customer, merchant: record.merchant, originalAmount: record.original_amount.toString(), outstandingDebt: record.outstanding_debt.toString(), amountRepaid: record.amount_repaid.toString(), dueAt: record.due_at.toString(), status: record.status };
  }
  async findPendingOrderReference(signature: string, orders: PendingOrder[]) {
    const transaction = await this.getValidTransaction(signature);
    const accountKeys = transaction.transaction.message.accountKeys.map((account) => account.pubkey.toBase58());
    const order = orders.find((candidate) => accountKeys.includes(candidate.reference));
    if (!order) throw new ApiError(422, "REFERENCE_MISSING", "Transaction does not contain a pending order reference");
    if (accountKeys[0] !== order.customer) throw new ApiError(422, "SIGNER_MISMATCH", "Transaction fee payer does not match the customer");
    return order.reference;
  }
  async findSignatureForReference(reference: PublicKey) {
    try {
      const signatures = await this.connection.getSignaturesForAddress(
        reference,
        { limit: 1 },
        "confirmed",
      );
      return signatures.find(({ err }) => err === null)?.signature ?? null;
    } catch {
      throw new ApiError(502, "RPC_ERROR", "Unable to look up payment reference on RPC");
    }
  }
  async listPurchaseRecords(customer: PublicKey) {
    let accounts;
    try {
      accounts = await this.connection.getProgramAccounts(this.programId, {
        commitment: "confirmed",
        filters: [
          {
            memcmp: {
              offset: 0,
              bytes: Buffer.from(accountDiscriminator("PurchaseRecord")).toString("base64"),
              encoding: "base64",
            },
          },
          { memcmp: { offset: 8, bytes: customer.toBase58() } },
        ],
      });
    } catch {
      throw new ApiError(502, "RPC_ERROR", "Unable to list customer purchases from RPC");
    }

    return accounts.map(({ account }) => {
      const data = Buffer.isBuffer(account.data)
        ? account.data
        : Buffer.from(account.data[0], "base64");
      const record = decodePurchaseRecord(data);
      if (record.customer !== customer.toBase58()) {
        throw new ApiError(502, "INVALID_ACCOUNT_DATA", "Purchase account does not match the requested customer");
      }
      return record;
    });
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
  private async getAccountInfo(address: PublicKey): Promise<Buffer | null> {
    try {
      const info = await this.connection.getAccountInfo(address);
      if (!info) return null;
      return Buffer.isBuffer(info.data) ? info.data : Buffer.from(info.data[0], "base64");
    } catch {
      throw new ApiError(502, "RPC_ERROR", "Unable to read account from RPC");
    }
  }
}
