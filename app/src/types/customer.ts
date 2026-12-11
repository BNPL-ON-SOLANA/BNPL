
/**
 * BNPL on Solana Pay
 * Customer dashboard data types
 *
 * Frontend developer: George Tsolos
 *
 * Temporary frontend types for the mock prototype.
 * Monetary amounts are represented in integer cents.
 */

export type PurchaseStatus =
  | "active"
  | "repaid"
  | "cancelled";

export type InstallmentStatus =
  | "pending"
  | "paid"
  | "overdue";

export interface RepaymentInstallment {
  id: string;
  installmentNumber: number;
  amountCents: number;
  dueDate: string;
  status: InstallmentStatus;
  paidAt?: string;
}

export interface CustomerPurchase {
  id: string;
  orderId: string;
  merchantName: string;
  amountCents: number;
  outstandingCents: number;
  createdAt: string;
  status: PurchaseStatus;
  installments: RepaymentInstallment[];
}

export interface CustomerCreditAccount {
  walletAddress: string;
  creditLimitCents: number;
  availableCreditCents: number;
  outstandingBalanceCents: number;
  currency: "USDC";
  purchases: CustomerPurchase[];
}

export interface RepaymentRequest {
  walletAddress: string;
  purchaseId: string;
  installmentId: string;
}

export interface RepaymentResult {
  success: boolean;
  message: string;
  account: CustomerCreditAccount;
}
