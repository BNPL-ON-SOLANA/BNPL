import { PublicKey } from "@solana/web3.js";
import { ApiError } from "../errors/api-error.js";
import type { ChainReader } from "../chain/reader.js";
import type { ChainMode } from "../config/options.js";
import type { PurchaseStore } from "./purchase-store.js";

export interface ConfirmOrderOptions {
  store: PurchaseStore;
  reader: ChainReader;
  chainMode: ChainMode;
  now: number;
}

export async function confirmOrder(
  reference: string,
  signature: string,
  options: ConfirmOrderOptions,
) {
  const { store, reader, chainMode, now } = options;
  let order = store.getPendingOrder(reference, now);

  if (!order) {
    const expiredOrder = store.getPendingOrderWithinGrace(reference, now);
    if (expiredOrder && store.isPendingOrderExpired(reference, now)) {
      const onChainSignature = chainMode === "real"
        ? await reader.findSignatureForReference(new PublicKey(reference))
        : null;
      if (!onChainSignature) {
        throw new ApiError(410, "ORDER_EXPIRED", "Pending order has expired");
      }
      if (onChainSignature !== signature) {
        throw new ApiError(422, "SIGNATURE_MISMATCH", "Signature does not match the payment reference");
      }
      order = expiredOrder;
    } else {
      if (store.isPendingOrderExpired(reference, now)) {
        throw new ApiError(410, "ORDER_EXPIRED", "Pending order has expired");
      }
      throw new ApiError(404, "ORDER_NOT_FOUND", "No pending order exists for this reference");
    }
  }

  const resolvedReference = chainMode === "mock"
    ? reference
    : await reader.findPendingOrderReference(signature, [order]);
  if (resolvedReference !== reference) {
    throw new ApiError(404, "ORDER_NOT_FOUND", "No pending order exists for this reference");
  }
  if (store.hasPurchase(order.purchaseId)) {
    throw new ApiError(409, "DUPLICATE_PURCHASE_ID", "Purchase ID was already confirmed");
  }
  if (store.hasSignature(signature)) {
    throw new ApiError(409, "DUPLICATE_SIGNATURE", "This transaction signature was already used");
  }

  const purchase = await reader.confirmPurchase(signature, order);
  store.savePurchaseAndDeletePending(purchase, order.reference);
  return { status: "confirmed" as const, purchaseId: purchase.purchaseId };
}
