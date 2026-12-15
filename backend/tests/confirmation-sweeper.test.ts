import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { MockChainReader } from "../src/chain/reader.js";
import { createConfirmationSweeper } from "../src/services/confirmation-sweeper.js";
import { SqlitePurchaseStore } from "../src/services/purchase-store.js";

const customer = new PublicKey("11111111111111111111111111111111");
const paidReference = "BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ";
const unpaidReference = "4Nd1mZQ6vQG4T8rFv8CkW7Yp2u5hJ9sL3xN6bD1aE2fG";

describe("confirmation sweeper", () => {
  it("confirms paid orders and skips unpaid orders", async () => {
    const store = new SqlitePurchaseStore(":memory:", 10, 30);
    store.savePendingOrder({
      reference: paidReference,
      purchaseId: "01".repeat(16),
      amount: "50",
      merchant: customer.toBase58(),
      customer: customer.toBase58(),
      createdAt: 100,
    });
    store.savePendingOrder({
      reference: unpaidReference,
      purchaseId: "02".repeat(16),
      amount: "60",
      merchant: customer.toBase58(),
      customer: customer.toBase58(),
      createdAt: 100,
    });

    const reader = new MockChainReader();
    vi.spyOn(reader, "findSignatureForReference").mockImplementation(
      async (reference) =>
        reference.toBase58() === paidReference ? "paid-signature" : null,
    );
    vi.spyOn(reader, "findPendingOrderReference")
      .mockResolvedValue(paidReference);
    const logger = { info: vi.fn(), error: vi.fn() };
    const sweeper = createConfirmationSweeper({
      store,
      reader,
      clock: () => 101,
      intervalSeconds: 15,
      logger,
    });

    await sweeper.sweepOnce();

    expect(store.hasPurchase("01".repeat(16))).toBe(true);
    expect(store.getPendingOrderWithinGrace(paidReference, 101)).toBeNull();
    expect(store.getPendingOrderWithinGrace(unpaidReference, 101)).not.toBeNull();
    expect(logger.info).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info.mock.calls[0]?.join(" ")).not.toContain("paid-signature");
  });

  it("does not run overlapping sweeps", async () => {
    const store = new SqlitePurchaseStore(":memory:", 10, 30);
    store.savePendingOrder({
      reference: paidReference,
      purchaseId: "03".repeat(16),
      amount: "50",
      merchant: customer.toBase58(),
      customer: customer.toBase58(),
      createdAt: 100,
    });
    const reader = new MockChainReader();
    let releaseLookup: ((signature: string | null) => void) | undefined;
    const lookup = new Promise<string | null>((resolve) => {
      releaseLookup = resolve;
    });
    const signatureLookup = vi.spyOn(reader, "findSignatureForReference")
      .mockReturnValue(lookup);
    vi.spyOn(reader, "findPendingOrderReference")
      .mockResolvedValue(paidReference);
    const sweeper = createConfirmationSweeper({
      store,
      reader,
      clock: () => 101,
      intervalSeconds: 15,
      logger: { info: vi.fn(), error: vi.fn() },
    });

    const firstSweep = sweeper.sweepOnce();
    await Promise.resolve();
    await sweeper.sweepOnce();
    expect(signatureLookup).toHaveBeenCalledOnce();

    releaseLookup?.("paid-signature");
    await firstSweep;
  });
});
