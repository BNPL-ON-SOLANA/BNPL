import Database from "better-sqlite3";

export interface PurchaseState {
  purchaseId: string;
  signature: string;
  customer: string;
  merchant: string;
  originalAmount: string;
  outstandingDebt: string;
  amountRepaid: string;
  dueAt: string;
  status: "Outstanding" | "Repaid" | "Overdue";
}

export interface PendingOrder {
  reference: string;
  purchaseId: string;
  amount: string;
  merchant: string;
  customer: string;
  createdAt: number;
}

export interface PurchaseStore {
  savePendingOrder(order: PendingOrder): void;
  getPendingOrder(reference: string, now: number): PendingOrder | null;
  getPendingOrderWithinGrace(reference: string, now: number): PendingOrder | null;
  listPendingOrders(now: number): PendingOrder[];
  listPendingOrdersWithinGrace(now: number): PendingOrder[];
  isPendingOrderExpired(reference: string, now: number): boolean;
  deleteExpiredPendingOrders(now: number): void;
  hasPurchase(purchaseId: string): boolean;
  hasSignature(signature: string): boolean;
  savePurchaseAndDeletePending(purchase: PurchaseState, reference: string): void;
  listPurchases(customer: string): PurchaseState[];
}

export class SqlitePurchaseStore implements PurchaseStore {
  private readonly db: Database.Database;

  constructor(filename = "purchases.sqlite", private readonly pendingOrderTtlSeconds = 900, private readonly pendingOrderGraceSeconds = 3600) {
    this.db = new Database(filename);
    this.db.exec(`CREATE TABLE IF NOT EXISTS purchases (
      purchase_id TEXT PRIMARY KEY,
      signature TEXT NOT NULL,
      customer TEXT NOT NULL,
      merchant TEXT NOT NULL,
      original_amount TEXT NOT NULL,
      outstanding_debt TEXT NOT NULL,
      amount_repaid TEXT NOT NULL,
      due_at TEXT NOT NULL,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pending_orders (
      reference TEXT PRIMARY KEY,
      purchase_id TEXT NOT NULL UNIQUE,
      amount TEXT NOT NULL,
      merchant TEXT NOT NULL,
      customer TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS purchases_signature_unique ON purchases(signature)`);
  }

  savePendingOrder(order: PendingOrder) {
    this.db.prepare(`INSERT INTO pending_orders
      (reference, purchase_id, amount, merchant, customer, created_at)
      VALUES (@reference, @purchaseId, @amount, @merchant, @customer, @createdAt)`).run(order);
  }

  getPendingOrder(reference: string, now: number) {
    const order = this.db.prepare("SELECT reference, purchase_id as purchaseId, amount, merchant, customer, created_at as createdAt FROM pending_orders WHERE reference = ?").get(reference) as PendingOrder | null;
    return order && now - order.createdAt <= this.pendingOrderTtlSeconds ? order : null;
  }

  getPendingOrderWithinGrace(reference: string, now: number) {
    const order = this.db.prepare("SELECT reference, purchase_id as purchaseId, amount, merchant, customer, created_at as createdAt FROM pending_orders WHERE reference = ?").get(reference) as PendingOrder | null;
    return order && now - order.createdAt <= this.pendingOrderTtlSeconds + this.pendingOrderGraceSeconds ? order : null;
  }

  listPendingOrders(now: number) {
    return (this.db.prepare("SELECT reference, purchase_id as purchaseId, amount, merchant, customer, created_at as createdAt FROM pending_orders ORDER BY created_at DESC").all() as PendingOrder[]).filter((order) => now - order.createdAt <= this.pendingOrderTtlSeconds);
  }

  listPendingOrdersWithinGrace(now: number) {
    return (this.db.prepare("SELECT reference, purchase_id as purchaseId, amount, merchant, customer, created_at as createdAt FROM pending_orders ORDER BY created_at DESC").all() as PendingOrder[]).filter((order) => now - order.createdAt <= this.pendingOrderTtlSeconds + this.pendingOrderGraceSeconds);
  }

  isPendingOrderExpired(reference: string, now: number) {
    const order = this.db.prepare("SELECT created_at as createdAt FROM pending_orders WHERE reference = ?").get(reference) as { createdAt: number } | null;
    return Boolean(order && now - order.createdAt > this.pendingOrderTtlSeconds);
  }

  deleteExpiredPendingOrders(now: number) {
    this.db.prepare("DELETE FROM pending_orders WHERE created_at < ?").run(now - this.pendingOrderTtlSeconds - this.pendingOrderGraceSeconds);
  }

  hasPurchase(purchaseId: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM purchases WHERE purchase_id = ?").get(purchaseId));
  }

  hasSignature(signature: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM purchases WHERE signature = ?").get(signature));
  }

  savePurchaseAndDeletePending(purchase: PurchaseState, reference: string) {
    const transaction = this.db.transaction(() => {
      this.db.prepare(`INSERT INTO purchases
      (purchase_id, signature, customer, merchant, original_amount, outstanding_debt, amount_repaid, due_at, status)
      VALUES (@purchaseId, @signature, @customer, @merchant, @originalAmount, @outstandingDebt, @amountRepaid, @dueAt, @status)`).run(purchase);
      this.db.prepare("DELETE FROM pending_orders WHERE reference = ?").run(reference);
    });
    transaction();
  }

  listPurchases(customer: string) {
    return this.db.prepare("SELECT purchase_id as purchaseId, signature, customer, merchant, original_amount as originalAmount, outstanding_debt as outstandingDebt, amount_repaid as amountRepaid, due_at as dueAt, status FROM purchases WHERE customer = ? ORDER BY due_at DESC").all(customer) as PurchaseState[];
  }

}
