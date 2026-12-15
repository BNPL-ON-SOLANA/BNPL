import { describe, expect, it } from "vitest";
import {
  loadPreparedOrders,
  removePreparedOrder,
  savePreparedOrder,
} from "../src/lib/orders/order-storage";

class MemoryStorage {
  private values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const firstOrder = {
  orderId: "order-1",
  description: "First purchase",
  amount: 10,
  reference: "reference-1",
  createdAt: 100,
};

describe("prepared order storage", () => {
  it("saves each order and loads the newest first", () => {
    const storage = new MemoryStorage();

    expect(savePreparedOrder(firstOrder, storage)).toBe(true);
    expect(savePreparedOrder({
      ...firstOrder,
      orderId: "order-2",
      reference: "reference-2",
      createdAt: 200,
    }, storage)).toBe(true);

    expect(loadPreparedOrders(storage)?.map(({ orderId }) => orderId))
      .toEqual(["order-2", "order-1"]);
  });

  it("removes a cleared order without affecting other saved orders", () => {
    const storage = new MemoryStorage();
    savePreparedOrder(firstOrder, storage);
    savePreparedOrder({
      ...firstOrder,
      reference: "reference-2",
      createdAt: 200,
    }, storage);

    expect(removePreparedOrder("reference-1", storage)).toBe(true);
    expect(loadPreparedOrders(storage)?.map(({ reference }) => reference))
      .toEqual(["reference-2"]);
  });

  it("returns an empty list when saved data is malformed", () => {
    const storage = new MemoryStorage();
    storage.setItem("bnpl-prepared-orders", "{");
    expect(loadPreparedOrders(storage)).toEqual([]);
  });

  it("reports storage access failures without throwing", () => {
    const unavailableStorage = {
      getItem() {
        throw new Error("storage blocked");
      },
      setItem() {
        throw new Error("storage blocked");
      },
      removeItem() {
        throw new Error("storage blocked");
      },
    };

    expect(loadPreparedOrders(unavailableStorage)).toBeNull();
    expect(savePreparedOrder(firstOrder, unavailableStorage)).toBe(false);
    expect(removePreparedOrder(firstOrder.reference, unavailableStorage))
      .toBe(false);
  });
});
