
/**
 * BNPL on Solana Pay
 * Backend API data types
 *
 * Frontend developer: George Tsolos
 *
 * These types represent the backend API contract.
 * Amounts are raw integer units, not USDC cents.
 */

export interface BackendHealthResponse {
  status: string;
}

export interface BackendErrorResponse {
  error: {
    code: string;
    message: string;
  };
}

export interface BackendMerchantResponse {
  label: string;
  icon: string;
}

export interface BackendCreditResponse {
  creditLimit: string;
  usedCredit: string;
}

export interface BackendPurchase {
  purchaseId: string;
  signature: string | null;
  customer: string;
  merchant: string;
  originalAmount: string;
  outstandingDebt: string;
  amountRepaid: string;
  dueAt: string;
  status: string;
}

export interface BackendPurchasesResponse {
  purchases: BackendPurchase[];
}

export interface BackendPaymentRequest {
  merchantId: string;
  account: string;
  amount: number;
  reference: string;
}

export interface BackendPaymentOrder {
  reference: string;
  purchaseId: string;
  amount: number;
  merchant: string;
  customer: string;
  createdAt: number;
}

export interface BackendPaymentResponse {
  transaction: string;
  message: string;
  order: BackendPaymentOrder;
}

export interface BackendConfirmationRequest {
  signature: string;
  reference: string;
}

export interface BackendConfirmationResponse {
  status: string;
  purchaseId: string;
}

export interface BackendOrderStatusResponse {
  status: "pending" | "confirmed" | "expired";
  purchaseId: string;
  signature: string | null;
  amount: string;
  createdAt: number;
}

export interface BackendRepayResponse {
  transaction: string;
  message: string;
}
