
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  ApiClientError,
  confirmBackendPurchase,
  createBackendRepayRequest,
  createBackendPayment,
  getBackendOrderStatus,
  getApiBaseUrl,
  getBackendHealth,
  getBackendMerchant,
} from "../src/lib/api/client";

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(
  data: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

describe("Backend API client", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://backend.example.test");
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns JSON from a successful health request", async () => {
    const payload = {
      status: "ok",
    };

    fetchMock.mockResolvedValueOnce(
      jsonResponse(payload),
    );

    const result = await getBackendHealth();

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      `${getApiBaseUrl()}/health`,
      expect.objectContaining({
        cache: "no-store",
        signal: expect.any(AbortSignal),
      }),
    );

    const [, options] = fetchMock.mock.calls[0]!;

    expect(options?.method ?? "GET").toBe("GET");

    const headers = new Headers(options?.headers);

    expect(headers.get("Accept")).toBe(
      "application/json",
    );
  });

  it("sends a correctly configured payment POST request", async () => {
    const payment = {
      merchantId: "demo-merchant",
      amount: 100,
      account: "test-customer",
      reference: "test-reference",
    };

    const payload = {
      transaction: "mock-serialized-transaction",
      message: "Payment created",
    };

    fetchMock.mockResolvedValueOnce(
      jsonResponse(payload),
    );

    const result = await createBackendPayment(payment);

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, options] = fetchMock.mock.calls[0]!;

    expect(url).toBe(
      `${getApiBaseUrl()}/pay/demo-merchant` +
        "?amount=100&reference=test-reference",
    );

    expect(options?.method).toBe("POST");
    expect(options?.cache).toBe("no-store");
    expect(options?.signal).toBeInstanceOf(AbortSignal);

    expect(options?.body).toBe(
      JSON.stringify({
        account: payment.account,
      }),
    );

    const headers = new Headers(options?.headers);

    expect(headers.get("Accept")).toBe(
      "application/json",
    );

    expect(headers.get("Content-Type")).toBe(
      "application/json",
    );
  });

  it("confirms a purchase using its signature and reference", async () => {
    const confirmation = {
      signature: "confirmed-signature",
      reference: "payment-reference",
    };
    const payload = {
      status: "confirmed",
      purchaseId: "purchase-123",
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(payload));

    await expect(
      confirmBackendPurchase(confirmation),
    ).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      `${getApiBaseUrl()}/purchases/confirm`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(confirmation),
      }),
    );
  });

  it("fetches order status using its payment reference", async () => {
    const payload = {
      status: "confirmed",
      purchaseId: "purchase-123",
      signature: "chain-signature",
      amount: "50",
      createdAt: 100,
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(payload));

    await expect(getBackendOrderStatus("payment reference"))
      .resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      `${getApiBaseUrl()}/orders/payment%20reference`,
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("requests a repayment transaction for the connected customer", async () => {
    const repayment = {
      purchaseId: "12".repeat(16),
      account: "customer-wallet",
      amount: "20",
    };
    const payload = {
      transaction: "unsigned-transaction",
      message: "Review and sign this repayment in your wallet",
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(payload));

    await expect(
      createBackendRepayRequest(
        repayment.purchaseId,
        repayment.account,
        repayment.amount,
      ),
    ).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      `${getApiBaseUrl()}/repay/${repayment.purchaseId}?amount=20`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ account: repayment.account }),
      }),
    );
  });

  it("preserves repayment backend errors", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        error: {
          code: "REPAY_EXCEEDS_DEBT",
          message: "Repayment amount exceeds the outstanding debt",
        },
      }, 422),
    );

    await expect(
      createBackendRepayRequest(
        "12".repeat(16),
        "customer-wallet",
        "100",
      ),
    ).rejects.toMatchObject({
      code: "REPAY_EXCEEDS_DEBT",
      status: 422,
    });
  });

  it("preserves structured purchase confirmation errors", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "ORDER_MISMATCH",
            message: "The payment does not match this order.",
          },
        },
        409,
      ),
    );

    await expect(
      confirmBackendPurchase({
        signature: "confirmed-signature",
        reference: "payment-reference",
      }),
    ).rejects.toMatchObject({
      name: "ApiClientError",
      code: "ORDER_MISMATCH",
      status: 409,
      message: "The payment does not match this order.",
    });
  });

  it("aborts a request after the 10-second timeout", async () => {
    vi.useFakeTimers();

    let capturedSignal: AbortSignal | undefined;

    fetchMock.mockImplementationOnce(
      (_input, options) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = options?.signal;

          if (!signal) {
            reject(new Error("Missing abort signal"));
            return;
          }

          capturedSignal = signal;

          signal.addEventListener(
            "abort",
            () => {
              reject(
                new DOMException(
                  "The request was aborted.",
                  "AbortError",
                ),
              );
            },
            { once: true },
          );
        }),
    );

    const request = getBackendHealth();

    // Attach the rejection assertion before advancing time.
    const assertion = expect(request).rejects.toMatchObject({
      name: "ApiClientError",
      code: "REQUEST_TIMEOUT",
      status: 0,
      message: "The backend request timed out.",
    });

    await vi.advanceTimersByTimeAsync(9999);

    expect(capturedSignal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    await assertion;

    expect(capturedSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves structured backend error details", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "MERCHANT_NOT_FOUND",
            message: "Merchant not found.",
          },
        },
        404,
      ),
    );

    const request = getBackendMerchant("missing-merchant");

    await expect(request).rejects.toBeInstanceOf(
      ApiClientError,
    );

    await expect(request).rejects.toMatchObject({
      name: "ApiClientError",
      code: "MERCHANT_NOT_FOUND",
      status: 404,
      message: "Merchant not found.",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses a fallback error for an unstructured backend response", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          message: "Internal server error",
        },
        500,
      ),
    );

    await expect(
      getBackendHealth(),
    ).rejects.toMatchObject({
      name: "ApiClientError",
      code: "API_ERROR",
      status: 500,
      message: "Request failed with status 500.",
    });
  });

  it("converts a failed fetch into a network error", async () => {
    fetchMock.mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );

    await expect(
      getBackendHealth(),
    ).rejects.toMatchObject({
      name: "ApiClientError",
      code: "NETWORK_ERROR",
      status: 0,
      message:
        "Unable to connect to the BNPL backend. " +
        "Check that the backend server is running.",
    });
  });

  it("rejects an invalid JSON response", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("This is not JSON", {
        status: 200,
      }),
    );

    await expect(
      getBackendHealth(),
    ).rejects.toMatchObject({
      name: "ApiClientError",
      code: "INVALID_RESPONSE",
      status: 200,
      message:
        "The backend returned an invalid JSON response.",
    });
  });
});
