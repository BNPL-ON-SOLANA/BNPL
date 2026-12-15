import type { BackendPurchase } from "../../types/backend";

export function calculateOutstandingDebt(
  purchases: Pick<BackendPurchase, "outstandingDebt">[],
): string {
  return purchases.reduce((total, purchase) => {
    if (!/^\d+$/.test(purchase.outstandingDebt)) {
      throw new Error("Purchase outstanding debt is invalid");
    }
    return total + BigInt(purchase.outstandingDebt);
  }, BigInt(0)).toString();
}
