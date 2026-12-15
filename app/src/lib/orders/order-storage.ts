export interface PreparedOrder {
  orderId: string;
  description: string;
  amount: number;
  reference: string;
  createdAt: number;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY = "bnpl-prepared-orders";
const MAX_SAVED_ORDERS = 20;

function getStorage(storage?: StorageLike): StorageLike {
  if (storage) return storage;
  if (typeof window === "undefined") {
    throw new Error("Local storage is unavailable");
  }
  return window.localStorage;
}

function isPreparedOrder(value: unknown): value is PreparedOrder {
  if (typeof value !== "object" || value === null) return false;
  const order = value as Record<string, unknown>;
  return (
    typeof order.orderId === "string" &&
    typeof order.description === "string" &&
    typeof order.amount === "number" &&
    Number.isSafeInteger(order.amount) &&
    order.amount > 0 &&
    typeof order.reference === "string" &&
    typeof order.createdAt === "number" &&
    Number.isFinite(order.createdAt)
  );
}

export function loadPreparedOrders(
  storage?: StorageLike,
): PreparedOrder[] | null {
  try {
    const raw = getStorage(storage).getItem(STORAGE_KEY);
    if (raw === null) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPreparedOrder)
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_SAVED_ORDERS);
  } catch {
    return null;
  }
}

export function savePreparedOrder(
  order: PreparedOrder,
  storage?: StorageLike,
): boolean {
  try {
    const target = getStorage(storage);
    const existing = loadPreparedOrders(target) ?? [];
    const orders = [
      order,
      ...existing.filter(({ reference }) => reference !== order.reference),
    ]
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_SAVED_ORDERS);
    target.setItem(STORAGE_KEY, JSON.stringify(orders));
    return true;
  } catch {
    return false;
  }
}

export function removePreparedOrder(
  reference: string,
  storage?: StorageLike,
): boolean {
  try {
    const target = getStorage(storage);
    const existing = loadPreparedOrders(target);
    if (existing === null) return false;
    target.setItem(
      STORAGE_KEY,
      JSON.stringify(existing.filter((order) => order.reference !== reference)),
    );
    return true;
  } catch {
    return false;
  }
}
