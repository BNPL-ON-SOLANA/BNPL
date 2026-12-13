
import { PublicKey } from "@solana/web3.js";

import type {
  CheckoutPaymentRequest,
  CheckoutPaymentLink,
  CheckoutValidationResult,
  SolanaPayTransactionRequestLink,
} from "../../types/solana-pay";

export const DEMO_MERCHANT_ID = "demo-merchant";

export const MAX_PAYMENT_AMOUNT = 1_000_000_000;

/**
 * Validate an untrusted checkout request.
 *
 * Validation does not establish that an order exists
 * or that a merchant has authorized the amount.
 */
export function validateCheckoutRequest(
  request: CheckoutPaymentRequest
): CheckoutValidationResult {
  const merchantId = request.merchantId.trim();
  const orderId = request.orderId.trim();
  const description = request.description.trim();
  const reference = request.reference.trim();
  const amount = request.amount;

  if (merchantId !== DEMO_MERCHANT_ID) {
    return {
      valid: false,
      error: "Unsupported merchant.",
    };
  }

  if (!orderId || orderId.length > 50) {
    return {
      valid: false,
      error: "Order ID must contain 1 to 50 characters.",
    };
  }

  if (!description || description.length > 200) {
    return {
      valid: false,
      error: "Description must contain 1 to 200 characters.",
    };
  }

  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount > MAX_PAYMENT_AMOUNT
  ) {
    return {
      valid: false,
      error: "Invalid payment amount.",
    };
  }

  try {
    const publicKey = new PublicKey(reference);

    if (publicKey.toBase58() !== reference) {
      throw new Error("Invalid reference");
    }
  } catch {
    return {
      valid: false,
      error: "Invalid Solana payment reference.",
    };
  }

  return {
    valid: true,
    request: {
      merchantId,
      orderId,
      description,
      amount,
      reference,
    },
  };
}

/**
 * Generate a browser-based development checkout URL.
 *
 * This is NOT a wallet-actionable Solana Pay URI.
 * No transaction is created or signed here.
 */
export function createCheckoutPaymentLink(
  request: CheckoutPaymentRequest,
  origin: string
): CheckoutPaymentLink {
  const result = validateCheckoutRequest(request);

  if (!result.valid) {
    throw new Error(result.error);
  }

  const baseUrl = new URL(origin);

  if (
    baseUrl.protocol !== "http:" &&
    baseUrl.protocol !== "https:"
  ) {
    throw new Error("Invalid checkout origin.");
  }

  const url = new URL("/checkout", baseUrl.origin);

  url.searchParams.set(
    "merchant",
    result.request.merchantId
  );

  url.searchParams.set(
    "orderId",
    result.request.orderId
  );

  url.searchParams.set(
    "description",
    result.request.description
  );

  url.searchParams.set(
    "amount",
    String(result.request.amount)
  );

  url.searchParams.set(
    "reference",
    result.request.reference
  );

  return {
    url: url.toString(),
    request: result.request,
    mode: "development-preview",
  };
}

/**
 * Generate a wallet-compatible Solana Pay transaction
 * request URI.
 *
 * The wallet supplies the customer's account in its
 * POST request to the backend.
 *
 * Generating this URI does not create, sign, submit,
 * or confirm a blockchain transaction.
 */
export function createSolanaPayTransactionRequestLink(
  request: CheckoutPaymentRequest,
  apiBaseUrl: string
): SolanaPayTransactionRequestLink {
  const result = validateCheckoutRequest(request);

  if (!result.valid) {
    throw new Error(result.error);
  }

  if (!apiBaseUrl.trim()) {
    throw new Error(
      "Configure NEXT_PUBLIC_API_BASE_URL before generating a Solana Pay link."
    );
  }

  let baseUrl: URL;

  try {
    baseUrl = new URL(apiBaseUrl.trim());
  } catch {
    throw new Error("Invalid backend API URL.");
  }

  if (
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error("Invalid backend API URL.");
  }

  if (baseUrl.protocol !== "https:") {
    throw new Error(
      "Solana Pay transaction requests require an HTTPS backend URL."
    );
  }

  const normalizedBaseUrl =
    baseUrl.toString().replace(/\/+$/, "");

  const merchantId = encodeURIComponent(
    result.request.merchantId
  );

  const transactionUrl = new URL(
    `${normalizedBaseUrl}/pay/${merchantId}`
  );

  transactionUrl.searchParams.set(
    "amount",
    String(result.request.amount)
  );

  transactionUrl.searchParams.set(
    "reference",
    result.request.reference
  );

  const transactionRequestUrl =
    transactionUrl.toString();

  return {
    url: `solana:${encodeURIComponent(transactionRequestUrl)}`,
    transactionRequestUrl,
    request: result.request,
    mode: "solana-pay-transaction-request",
  };
}

/**
 * Parse and validate checkout URL parameters.
 */
export function parseCheckoutPaymentRequest(
  params: URLSearchParams
): CheckoutValidationResult {
  const required = [
    "merchant",
    "orderId",
    "description",
    "amount",
    "reference",
  ];

  for (const name of required) {
    if (params.getAll(name).length !== 1) {
      return {
        valid: false,
        error: `Missing or duplicated parameter: ${name}`,
      };
    }
  }

  const rawAmount = params.get("amount") ?? "";

  if (!/^[0-9]+$/.test(rawAmount)) {
    return {
      valid: false,
      error: "Payment amount must be a positive integer.",
    };
  }

  return validateCheckoutRequest({
    merchantId: params.get("merchant") ?? "",
    orderId: params.get("orderId") ?? "",
    description: params.get("description") ?? "",
    amount: Number(rawAmount),
    reference: params.get("reference") ?? "",
  });
}
