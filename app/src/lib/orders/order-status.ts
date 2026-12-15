import type { BackendOrderStatusResponse } from "../../types/backend";

export type OrderDisplayStatus =
  | { kind: "awaiting" }
  | { kind: "expired" }
  | {
      kind: "confirmed";
      purchaseId: string;
      signature: string | null;
    };

export function mapOrderStatus(
  order: BackendOrderStatusResponse,
): OrderDisplayStatus {
  if (order.status === "confirmed") {
    return {
      kind: "confirmed",
      purchaseId: order.purchaseId,
      signature: order.signature,
    };
  }
  return order.status === "expired"
    ? { kind: "expired" }
    : { kind: "awaiting" };
}
