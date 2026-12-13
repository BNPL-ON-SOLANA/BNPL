import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";

import {
  DEMO_MERCHANT_ID,
  MAX_PAYMENT_AMOUNT,
  createSolanaPayTransactionRequestLink,
} from "../src/lib/solana-pay/payment-request";

const API_URL = "https://backend.example.test";

const request = {
  merchantId: DEMO_MERCHANT_ID,
  orderId: "ORDER-001",
  description: "Test BNPL purchase",
  amount: 100,
  reference: Keypair.generate().publicKey.toBase58(),
};

describe("createSolanaPayTransactionRequestLink", () => {
  it("creates a Solana Pay transaction request URI", () => {
    const result =
      createSolanaPayTransactionRequestLink(
        request,
        API_URL
      );

    expect(result.url.startsWith("solana:")).toBe(true);

    expect(result.mode).toBe(
      "solana-pay-transaction-request"
    );

    expect(result.request).toEqual(request);
  });

  it("encodes the complete transaction request URL", () => {
    const result =
      createSolanaPayTransactionRequestLink(
        request,
        API_URL
      );

    expect(result.url).toBe(
      `solana:${encodeURIComponent(result.transactionRequestUrl)}`
    );

    expect(
      decodeURIComponent(result.url.slice("solana:".length))
    ).toBe(result.transactionRequestUrl);
  });

  it("uses the backend payment endpoint", () => {
    const result =
      createSolanaPayTransactionRequestLink(
        request,
        API_URL
      );

    const url = new URL(result.transactionRequestUrl);

    expect(url.origin).toBe(API_URL);
    expect(url.pathname).toBe("/pay/demo-merchant");
    expect(url.searchParams.get("amount")).toBe("100");
    expect(url.searchParams.get("reference")).toBe(
      request.reference
    );
  });

  it("does not include a customer account or preview metadata", () => {
    const result =
      createSolanaPayTransactionRequestLink(
        request,
        API_URL
      );

    const url = new URL(result.transactionRequestUrl);

    expect(
      Array.from(url.searchParams.keys()).sort()
    ).toEqual(["amount", "reference"]);
  });

  it("removes trailing backend URL slashes", () => {
    const result =
      createSolanaPayTransactionRequestLink(
        request,
        `${API_URL}///`
      );

    expect(
      new URL(result.transactionRequestUrl).pathname
    ).toBe("/pay/demo-merchant");
  });

  it("preserves a configured backend path prefix", () => {
    const result =
      createSolanaPayTransactionRequestLink(
        request,
        `${API_URL}/api/`
      );

    expect(
      new URL(result.transactionRequestUrl).pathname
    ).toBe("/api/pay/demo-merchant");
  });

  it.each(["", "   "])(
    "rejects missing backend configuration",
    (baseUrl) => {
      expect(() =>
        createSolanaPayTransactionRequestLink(
          request,
          baseUrl
        )
      ).toThrow("Configure NEXT_PUBLIC_API_BASE_URL");
    }
  );

  it.each([
    "invalid-url",
    "/api",
    "https://user:password@backend.example.test",
    "https://backend.example.test?debug=true",
    "https://backend.example.test#fragment",
  ])("rejects invalid backend URL: %s", (baseUrl) => {
    expect(() =>
      createSolanaPayTransactionRequestLink(
        request,
        baseUrl
      )
    ).toThrow("Invalid backend API URL.");
  });

  it.each([
    "http://localhost:3000",
    "http://backend.example.test",
    "ftp://backend.example.test",
  ])("requires HTTPS: %s", (baseUrl) => {
    expect(() =>
      createSolanaPayTransactionRequestLink(
        request,
        baseUrl
      )
    ).toThrow("require an HTTPS backend URL");
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    MAX_PAYMENT_AMOUNT + 1,
  ])("rejects invalid amount: %s", (amount) => {
    expect(() =>
      createSolanaPayTransactionRequestLink(
        { ...request, amount },
        API_URL
      )
    ).toThrow("Invalid payment amount.");
  });

  it.each([1, MAX_PAYMENT_AMOUNT])(
    "accepts boundary amount: %s",
    (amount) => {
      const result =
        createSolanaPayTransactionRequestLink(
          { ...request, amount },
          API_URL
        );

      expect(
        new URL(
          result.transactionRequestUrl
        ).searchParams.get("amount")
      ).toBe(String(amount));
    }
  );

  it("rejects an unsupported merchant", () => {
    expect(() =>
      createSolanaPayTransactionRequestLink(
        { ...request, merchantId: "unknown-merchant" },
        API_URL
      )
    ).toThrow("Unsupported merchant.");
  });

  it("rejects an invalid Solana reference", () => {
    expect(() =>
      createSolanaPayTransactionRequestLink(
        { ...request, reference: "invalid-reference" },
        API_URL
      )
    ).toThrow("Invalid Solana payment reference.");
  });
});
