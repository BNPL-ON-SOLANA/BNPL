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
  status: "Outstanding" | "Repaid";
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
  getPendingOrder(reference: string): PendingOrder | null;
  hasPurchase(purchaseId: string): boolean;
  savePurchase(purchase: PurchaseState): void;
  listPurchases(customer: string): PurchaseState[];
  getCredit(customer: string): { creditLimit: string; usedCredit: string };
}

export class SqlitePurchaseStore implements PurchaseStore {
  private readonly db: Database.Database;

  constructor(filename = "purchases.sqlite") {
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
    )`);
  }

  savePendingOrder(order: PendingOrder) {
    this.db.prepare(`INSERT INTO pending_orders
      (reference, purchase_id, amount, merchant, customer, created_at)
      VALUES (@reference, @purchaseId, @amount, @merchant, @customer, @createdAt)`).run(order);
  }

  getPendingOrder(reference: string) {
    return this.db.prepare("SELECT reference, purchase_id as purchaseId, amount, merchant, customer, created_at as createdAt FROM pending_orders WHERE reference = ?").get(reference) as PendingOrder | null;
  }

  hasPurchase(purchaseId: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM purchases WHERE purchase_id = ?").get(purchaseId));
  }

  savePurchase(purchase: PurchaseState) {
    this.db.prepare(`INSERT INTO purchases
      (purchase_id, signature, customer, merchant, original_amount, outstanding_debt, amount_repaid, due_at, status)
      VALUES (@purchaseId, @signature, @customer, @merchant, @originalAmount, @outstandingDebt, @amountRepaid, @dueAt, @status)`).run(purchase);
  }

  listPurchases(customer: string) {
    return this.db.prepare("SELECT purchase_id as purchaseId, signature, customer, merchant, original_amount as originalAmount, outstanding_debt as outstandingDebt, amount_repaid as amountRepaid, due_at as dueAt, status FROM purchases WHERE customer = ? ORDER BY due_at DESC").all(customer) as PurchaseState[];
  }

  getCredit(customer: string) {
    const rows = this.listPurchases(customer);
    const usedCredit = rows.reduce((sum, row) => sum + BigInt(row.outstandingDebt), 0n);
    return { creditLimit: "1000", usedCredit: usedCredit.toString() };
  }
}
