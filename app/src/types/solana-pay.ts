
/**
 * BNPL on Solana Pay
 * Frontend developer: George Tsolos
 *
 * Development checkout request types.
 * Amounts are raw backend units until settlement
 * mint decimals are confirmed by the team.
 */

export interface CheckoutPaymentRequest {
  merchantId: string;
  orderId: string;
  description: string;
  amount: number;
  reference: string;
}

export interface CheckoutPaymentLink {
  url: string;
  request: CheckoutPaymentRequest;
  mode: "development-preview";
}

export type CheckoutValidationResult =
  | {
      valid: true;
      request: CheckoutPaymentRequest;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Wallet-compatible Solana Pay transaction request.
 */
export interface SolanaPayTransactionRequestLink {
  url: string;
  transactionRequestUrl: string;
  request: CheckoutPaymentRequest;
  mode: "solana-pay-transaction-request";
}
