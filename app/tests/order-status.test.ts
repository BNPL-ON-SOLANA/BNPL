import { describe, expect, it } from "vitest";
import { mapOrderStatus } from "../src/lib/orders/order-status";
import type { BackendOrderStatusResponse } from "../src/types/backend";

const baseOrder = {
  purchaseId: "purchase-id",
  signature: null,
  amount: "50",
  createdAt: 100,
};

describe("order status mapping", () => {
  it("maps pending orders to awaiting payment", () => {
    expect(mapOrderStatus({
      ...baseOrder,
      status: "pending",
    } satisfies BackendOrderStatusResponse)).toEqual({ kind: "awaiting" });
  });

  it("maps confirmed orders with their transaction details", () => {
    expect(mapOrderStatus({
      ...baseOrder,
      signature: "transaction-signature",
      status: "confirmed",
    } satisfies BackendOrderStatusResponse)).toEqual({
      kind: "confirmed",
      purchaseId: "purchase-id",
      signature: "transaction-signature",
    });
  });

  it("maps expired orders", () => {
    expect(mapOrderStatus({
      ...baseOrder,
      status: "expired",
    } satisfies BackendOrderStatusResponse)).toEqual({ kind: "expired" });
  });
});
