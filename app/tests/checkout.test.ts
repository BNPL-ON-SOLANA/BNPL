
import { describe, expect, it } from "vitest";

import {
  DEMO_MERCHANT_ID,
  MAX_PAYMENT_AMOUNT,
  parseCheckoutPaymentRequest,
  createCheckoutPaymentLink,
} from "../src/lib/solana-pay/payment-request";

const VALID_REFERENCE =
  "11111111111111111111111111111111";

function createValidParams(): URLSearchParams {
  return new URLSearchParams({
    merchant: DEMO_MERCHANT_ID,
    orderId: "ORDER-001",
    description: "Test purchase",
    amount: "100",
    reference: VALID_REFERENCE,
  });
}

describe("parseCheckoutPaymentRequest", () => {
  it("accepts a valid checkout request", () => {
    const result = parseCheckoutPaymentRequest(
      createValidParams()
    );

    expect(result).toEqual({
      valid: true,
      request: {
        merchantId: DEMO_MERCHANT_ID,
        orderId: "ORDER-001",
        description: "Test purchase",
        amount: 100,
        reference: VALID_REFERENCE,
      },
    });
  });

  it.each([
    "merchant",
    "orderId",
    "description",
    "amount",
    "reference",
  ])("rejects a missing %s parameter", (name) => {
    const params = createValidParams();
    params.delete(name);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: `Missing or duplicated parameter: ${name}`,
    });
  });

  it.each([
    "merchant",
    "orderId",
    "description",
    "amount",
    "reference",
  ])("rejects a duplicated %s parameter", (name) => {
    const params = createValidParams();
    params.append(name, params.get(name)!);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: `Missing or duplicated parameter: ${name}`,
    });
  });

  it("rejects an unsupported merchant", () => {
    const params = createValidParams();
    params.set("merchant", "unknown-merchant");

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: "Unsupported merchant.",
    });
  });

  it.each([
    "",
    "   ",
    "a".repeat(51),
  ])("rejects an invalid order ID", (orderId) => {
    const params = createValidParams();
    params.set("orderId", orderId);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: "Order ID must contain 1 to 50 characters.",
    });
  });

  it.each([
    "",
    "   ",
    "a".repeat(201),
  ])("rejects an invalid description", (description) => {
    const params = createValidParams();
    params.set("description", description);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: "Description must contain 1 to 200 characters.",
    });
  });

  it.each([
    "",
    "-100",
    "1.5",
    "abc",
    "NaN",
    "Infinity",
    "1e3",
    " 100 ",
  ])("rejects malformed amount %s", (amount) => {
    const params = createValidParams();
    params.set("amount", amount);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: "Payment amount must be a positive integer.",
    });
  });

  it.each([
    "0",
    String(MAX_PAYMENT_AMOUNT + 1),
    "9007199254740993",
  ])("rejects out-of-range amount %s", (amount) => {
    const params = createValidParams();
    params.set("amount", amount);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: "Invalid payment amount.",
    });
  });

  it.each([
    "1",
    String(MAX_PAYMENT_AMOUNT),
  ])("accepts boundary amount %s", (amount) => {
    const params = createValidParams();
    params.set("amount", amount);

    expect(parseCheckoutPaymentRequest(params)).toMatchObject({
      valid: true,
      request: {
        amount: Number(amount),
      },
    });
  });

  it.each([
    "",
    "invalid-reference",
    "0OIl",
  ])("rejects invalid Solana references", (reference) => {
    const params = createValidParams();
    params.set("reference", reference);

    expect(parseCheckoutPaymentRequest(params)).toEqual({
      valid: false,
      error: "Invalid Solana payment reference.",
    });
  });

  it("trims surrounding whitespace from text fields", () => {
    const params = createValidParams();

    params.set("merchant", ` ${DEMO_MERCHANT_ID} `);
    params.set("orderId", " ORDER-001 ");
    params.set("description", " Test purchase ");

    expect(parseCheckoutPaymentRequest(params)).toMatchObject({
      valid: true,
      request: {
        merchantId: DEMO_MERCHANT_ID,
        orderId: "ORDER-001",
        description: "Test purchase",
      },
    });
  });
});

describe("createCheckoutPaymentLink", () => {
  const request = {
    merchantId: DEMO_MERCHANT_ID,
    orderId: "ORDER-001",
    description: "Test purchase",
    amount: 100,
    reference: VALID_REFERENCE,
  };

  it("creates a valid development checkout link", () => {
    const result = createCheckoutPaymentLink(
      request,
      "http://localhost:3001"
    );

    const url = new URL(result.url);

    expect(url.pathname).toBe("/checkout");
    expect(result.mode).toBe("development-preview");

    expect(
      parseCheckoutPaymentRequest(url.searchParams)
    ).toEqual({
      valid: true,
      request,
    });
  });

  it("rejects unsupported URL protocols", () => {
    expect(() =>
      createCheckoutPaymentLink(
        request,
        "ftp://example.com"
      )
    ).toThrow("Invalid checkout origin.");
  });

  it("rejects invalid payment requests", () => {
    expect(() =>
      createCheckoutPaymentLink(
        { ...request, amount: 0 },
        "http://localhost:3001"
      )
    ).toThrow("Invalid payment amount.");
  });
});
