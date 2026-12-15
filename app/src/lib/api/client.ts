/**
 * BNPL on Solana Pay
 * Frontend backend API client
 *
 * Frontend developer: George Tsolos
 */

import type {
  BackendHealthResponse,
  BackendMerchantResponse,
  BackendCreditResponse,
  BackendPurchasesResponse,
  BackendPaymentRequest,
  BackendPaymentResponse,
  BackendConfirmationRequest,
  BackendConfirmationResponse,
  BackendOrderStatusResponse,
  BackendRepayResponse,
} from "../../types/backend";

function resolveApiBaseUrl(): string {
  const configuredUrl =
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim();

  if (!configuredUrl) {
    return "";
  }

  try {
    const url = new URL(configuredUrl);

    if (
      (url.protocol !== "http:" &&
        url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return "";
    }

    return url.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

const REQUEST_TIMEOUT_MS = 10000;

/**
 * Structured API error.
 */

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(
    message: string,
    code: string,
    status: number,
  ) {
    super(message);

    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Safely extract backend error details.
 */

function extractError(
  data: unknown,
  status: number,
): ApiClientError {
  if (
    typeof data === "object" &&
    data !== null &&
    "error" in data
  ) {
    const error = data.error;

    if (
      typeof error === "object" &&
      error !== null
    ) {
      const code =
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : "API_ERROR";

      const message =
        "message" in error &&
        typeof error.message === "string"
          ? error.message
          : `Request failed with status ${status}.`;

      return new ApiClientError(
        message,
        code,
        status,
      );
    }
  }

  return new ApiClientError(
    `Request failed with status ${status}.`,
    "API_ERROR",
    status,
  );
}

/**
 * Shared HTTP request function.
 */

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const apiBaseUrl = getApiBaseUrl();

  if (!apiBaseUrl) {
    throw new ApiClientError(
      "Configure a valid NEXT_PUBLIC_API_BASE_URL.",
      "API_CONFIGURATION_ERROR",
      0,
    );
  }

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );

  try {
    const headers = new Headers(options.headers);

    headers.set("Accept", "application/json");

    if (options.body) {
      headers.set(
        "Content-Type",
        "application/json",
      );
    }

    const response = await fetch(
      `${apiBaseUrl}${path}`,
      {
        ...options,
        headers,
        cache: "no-store",
        signal: controller.signal,
      },
    );

    const responseText = await response.text();

    let data: unknown;

    try {
      data = JSON.parse(responseText);
    } catch {
      throw new ApiClientError(
        "The backend returned an invalid JSON response.",
        "INVALID_RESPONSE",
        response.status,
      );
    }

    if (!response.ok) {
      throw extractError(data, response.status);
    }

    return data as T;
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }

    if (controller.signal.aborted) {
      throw new ApiClientError(
        "The backend request timed out.",
        "REQUEST_TIMEOUT",
        0,
      );
    }

    throw new ApiClientError(
      "Unable to connect to the BNPL backend. Check that the backend server is running.",
      "NETWORK_ERROR",
      0,
    );
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Backend configuration.
 */

export function getApiBaseUrl(): string {
  return resolveApiBaseUrl();
}

/**
 * GET /health
 */

export async function getBackendHealth():
  Promise<BackendHealthResponse> {
  return request<BackendHealthResponse>(
    "/health",
  );
}

/**
 * GET /pay/:merchantId
 */

export async function getBackendMerchant(
  merchantId: string,
): Promise<BackendMerchantResponse> {
  return request<BackendMerchantResponse>(
    `/pay/${encodeURIComponent(merchantId)}`,
  );
}

/**
 * GET /customers/:wallet/credit
 */

export async function getBackendCustomerCredit(
  walletAddress: string,
): Promise<BackendCreditResponse> {
  return request<BackendCreditResponse>(
    `/customers/${encodeURIComponent(walletAddress)}/credit`,
  );
}

/**
 * GET /customers/:wallet/purchases
 */

export async function getBackendCustomerPurchases(
  walletAddress: string,
): Promise<BackendPurchasesResponse> {
  return request<BackendPurchasesResponse>(
    `/customers/${encodeURIComponent(walletAddress)}/purchases`,
  );
}

export async function getBackendOrderStatus(
  reference: string,
): Promise<BackendOrderStatusResponse> {
  return request<BackendOrderStatusResponse>(
    `/orders/${encodeURIComponent(reference)}`,
  );
}

export async function createBackendRepayRequest(
  purchaseId: string,
  account: string,
  amount: string,
): Promise<BackendRepayResponse> {
  if (!/^[0-9a-fA-F]{32}$/.test(purchaseId)) {
    throw new ApiClientError(
      "Purchase ID must be 16 bytes encoded as hexadecimal.",
      "INVALID_PURCHASE_ID",
      400,
    );
  }
  if (
    !account.trim() ||
    !/^\d+$/.test(amount) ||
    BigInt(amount) <= BigInt(0)
  ) {
    throw new ApiClientError(
      "A wallet address and positive repayment amount are required.",
      "INVALID_REPAYMENT",
      400,
    );
  }

  const query = new URLSearchParams({ amount });
  return request<BackendRepayResponse>(
    `/repay/${encodeURIComponent(purchaseId)}?${query.toString()}`,
    {
      method: "POST",
      body: JSON.stringify({ account }),
    },
  );
}

/**
 * POST /pay/:merchantId
 *
 * Amounts are raw backend integer units.
 * The returned transaction must not be signed
 * when the backend is running in mock mode.
 */

export async function createBackendPayment(
  payment: BackendPaymentRequest,
): Promise<BackendPaymentResponse> {
  if (
    !Number.isSafeInteger(payment.amount) ||
    payment.amount <= 0 ||
    payment.amount > 1_000_000_000
  ) {
    throw new ApiClientError(
      "Enter a valid positive integer payment amount.",
      "INVALID_AMOUNT",
      400,
    );
  }

  if (
    !payment.merchantId.trim() ||
    !payment.account.trim() ||
    !payment.reference.trim()
  ) {
    throw new ApiClientError(
      "Merchant, customer and reference are required.",
      "INVALID_PAYMENT",
      400,
    );
  }

  if (payment.account === payment.reference) {
    throw new ApiClientError(
      "The payment reference must differ from the customer address.",
      "INVALID_REFERENCE",
      400,
    );
  }

  const query = new URLSearchParams({
    amount: String(payment.amount),
    reference: payment.reference,
  });

  return request<BackendPaymentResponse>(
    `/pay/${encodeURIComponent(payment.merchantId)}?${query.toString()}`,
    {
      method: "POST",
      body: JSON.stringify({
        account: payment.account,
      }),
    },
  );
}

/**
 * POST /purchases/confirm
 *
 * Local mock demonstration only.
 * Disabled by default.
 *
 * The frontend flag is not a backend security
 * control and does not verify the chain mode.
 */

export async function confirmBackendMockPurchase(
  confirmation: BackendConfirmationRequest,
): Promise<BackendConfirmationResponse> {
  const enabled =
    process.env.NODE_ENV === "development" &&
    process.env.NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION ===
    "true";

  if (!enabled) {
    throw new ApiClientError(
      "Mock purchase confirmation is disabled.",
      "MOCK_CONFIRMATION_DISABLED",
      403,
    );
  }

  if (
    !confirmation.signature.trim() ||
    !confirmation.reference.trim()
  ) {
    throw new ApiClientError(
      "Signature and payment reference are required.",
      "INVALID_CONFIRMATION",
      400,
    );
  }

  return request<BackendConfirmationResponse>(
    "/purchases/confirm",
    {
      method: "POST",
      body: JSON.stringify(confirmation),
    },
  );
}

export async function confirmBackendPurchase(
  confirmation: BackendConfirmationRequest,
): Promise<BackendConfirmationResponse> {
  if (
    !confirmation.signature.trim() ||
    !confirmation.reference.trim()
  ) {
    throw new ApiClientError(
      "Signature and payment reference are required.",
      "INVALID_CONFIRMATION",
      400,
    );
  }

  return request<BackendConfirmationResponse>(
    "/purchases/confirm",
    {
      method: "POST",
      body: JSON.stringify(confirmation),
    },
  );
}

/**
 * Convert an unsigned raw integer string to BigInt.
 */

function parseRawAmount(amount: string): bigint {
  if (!/^\d+$/.test(amount)) {
    throw new ApiClientError(
      "The backend returned an invalid amount.",
      "INVALID_BACKEND_AMOUNT",
      0,
    );
  }

  return BigInt(amount);
}

/**
 * Calculate available credit without losing
 * integer precision.
 */

export function calculateAvailableCredit(
  credit: BackendCreditResponse,
): string {
  const limit = parseRawAmount(credit.creditLimit);
  const used = parseRawAmount(credit.usedCredit);

  return (limit > used ? limit - used : BigInt(0))
    .toString();
}

/**
 * Calculate credit utilization as a percentage.
 */

export function calculateCreditUtilization(
  credit: BackendCreditResponse,
): number {
  const limit = parseRawAmount(credit.creditLimit);
  const used = parseRawAmount(credit.usedCredit);

  if (limit === BigInt(0)) {
    return 0;
  }

  const cappedUsed = used > limit ? limit : used;

  return Number(
    (cappedUsed * BigInt(10000)) / limit,
  ) / 100;
}

/**
 * Display raw backend units without assuming
 * settlement token decimals.
 */

export function formatRawAmount(
  amount: string,
): string {
  return `${parseRawAmount(amount).toLocaleString("en-US")} units`;
}

/**
 * Convert backend Unix timestamps into
 * readable UTC dates.
 */

export function formatBackendDate(
  timestamp: string | number,
): string {
  const seconds = Number(timestamp);

  if (!Number.isFinite(seconds)) {
    return "Unknown date";
  }

  const date = new Date(seconds * 1000);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date) + " UTC";
}

/**
 * Convert API errors into user-friendly messages.
 */

export function getApiErrorMessage(
  error: unknown,
): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "An unexpected error occurred.";
}
