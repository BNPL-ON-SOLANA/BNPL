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

export interface OrderStatusSnapshot {
  status: "pending" | "confirmed" | "expired";
  purchaseId: string;
  signature: string | null;
  amount: string;
  createdAt: number;
}

export interface PurchaseStore {
  savePendingOrder(order: PendingOrder): void;
  getPendingOrder(reference: string, now: number): PendingOrder | null;
  getPendingOrderWithinGrace(reference: string, now: number): PendingOrder | null;
  listPendingOrders(now: number): PendingOrder[];
  listPendingOrdersWithinGrace(now: number): PendingOrder[];
  getOrderStatus(reference: string, now: number): OrderStatusSnapshot | null;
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
      status TEXT NOT NULL,
      reference TEXT,
      created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS pending_orders (
      reference TEXT PRIMARY KEY,
      purchase_id TEXT NOT NULL UNIQUE,
      amount TEXT NOT NULL,
      merchant TEXT NOT NULL,
      customer TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS expired_orders (
      reference TEXT PRIMARY KEY,
      purchase_id TEXT NOT NULL,
      amount TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS purchases_signature_unique ON purchases(signature)`);
    const purchaseColumns = this.db.pragma("table_info(purchases)") as { name: string }[];
    if (!purchaseColumns.some(({ name }) => name === "reference")) {
      this.db.exec("ALTER TABLE purchases ADD COLUMN reference TEXT");
    }
    if (!purchaseColumns.some(({ name }) => name === "created_at")) {
      this.db.exec("ALTER TABLE purchases ADD COLUMN created_at INTEGER");
    }
  }

  savePendingOrder(order: PendingOrder) {
    this.db.prepare("DELETE FROM expired_orders WHERE reference = ?").run(order.reference);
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

  getOrderStatus(reference: string, now: number): OrderStatusSnapshot | null {
    const purchase = this.db.prepare(`SELECT purchase_id as purchaseId, signature, original_amount as amount, created_at as createdAt
      FROM purchases WHERE reference = ?`).get(reference) as Omit<OrderStatusSnapshot, "status"> | null;
    if (purchase && purchase.createdAt !== null) {
      return { ...purchase, status: "confirmed" };
    }
    const pending = this.db.prepare(`SELECT purchase_id as purchaseId, amount, created_at as createdAt
      FROM pending_orders WHERE reference = ?`).get(reference) as { purchaseId: string; amount: string; createdAt: number } | null;
    if (pending) {
      return {
        ...pending,
        signature: null,
        status: now - pending.createdAt <= this.pendingOrderTtlSeconds ? "pending" : "expired",
      };
    }
    const expired = this.db.prepare(`SELECT purchase_id as purchaseId, amount, created_at as createdAt
      FROM expired_orders WHERE reference = ?`).get(reference) as { purchaseId: string; amount: string; createdAt: number } | null;
    return expired ? { ...expired, signature: null, status: "expired" } : null;
  }

  isPendingOrderExpired(reference: string, now: number) {
    const order = this.db.prepare("SELECT created_at as createdAt FROM pending_orders WHERE reference = ?").get(reference) as { createdAt: number } | null;
    return Boolean((order && now - order.createdAt > this.pendingOrderTtlSeconds) || this.db.prepare("SELECT 1 FROM expired_orders WHERE reference = ?").get(reference));
  }

  deleteExpiredPendingOrders(now: number) {
    const cutoff = now - this.pendingOrderTtlSeconds - this.pendingOrderGraceSeconds;
    const moveExpired = this.db.transaction(() => {
      this.db.prepare(`INSERT OR IGNORE INTO expired_orders (reference, purchase_id, amount, created_at)
        SELECT reference, purchase_id, amount, created_at FROM pending_orders WHERE created_at < ?`).run(cutoff);
      this.db.prepare("DELETE FROM pending_orders WHERE created_at < ?").run(cutoff);
    });
    moveExpired();
  }

  hasPurchase(purchaseId: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM purchases WHERE purchase_id = ?").get(purchaseId));
  }

  hasSignature(signature: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM purchases WHERE signature = ?").get(signature));
  }

  savePurchaseAndDeletePending(purchase: PurchaseState, reference: string) {
    const transaction = this.db.transaction(() => {
      const pending = this.db.prepare("SELECT created_at as createdAt FROM pending_orders WHERE reference = ?").get(reference) as { createdAt: number } | null;
      this.db.prepare(`INSERT INTO purchases
      (purchase_id, signature, customer, merchant, original_amount, outstanding_debt, amount_repaid, due_at, status, reference, created_at)
      VALUES (@purchaseId, @signature, @customer, @merchant, @originalAmount, @outstandingDebt, @amountRepaid, @dueAt, @status, @reference, @createdAt)`).run({
        ...purchase,
        reference,
        createdAt: pending?.createdAt ?? null,
      });
      this.db.prepare("DELETE FROM pending_orders WHERE reference = ?").run(reference);
    });
    transaction();
  }

  listPurchases(customer: string) {
    return this.db.prepare("SELECT purchase_id as purchaseId, signature, customer, merchant, original_amount as originalAmount, outstanding_debt as outstandingDebt, amount_repaid as amountRepaid, due_at as dueAt, status FROM purchases WHERE customer = ? ORDER BY due_at DESC").all(customer) as PurchaseState[];
  }

}
