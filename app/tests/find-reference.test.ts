import { PublicKey } from "@solana/web3.js";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { findSignatureByReference } from "../src/lib/solana-pay/find-reference";

const reference = new PublicKey(
  "11111111111111111111111111111111",
);

function signatureInfo(
  signature: string,
  confirmationStatus: "processed" | "confirmed" | "finalized",
  err: { InstructionError: [number, string] } | null = null,
) {
  return {
    signature,
    slot: 1,
    err,
    memo: null,
    blockTime: null,
    confirmationStatus,
  };
}

describe("findSignatureByReference", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("finds the confirmed signature on the third poll", async () => {
    vi.useFakeTimers();

    const getSignaturesForAddress = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        signatureInfo("confirmed-signature", "confirmed"),
      ]);

    const result = findSignatureByReference(
      { getSignaturesForAddress },
      reference,
    );

    await vi.advanceTimersByTimeAsync(4000);

    await expect(result).resolves.toBe("confirmed-signature");
    expect(getSignaturesForAddress).toHaveBeenCalledTimes(3);
    expect(getSignaturesForAddress).toHaveBeenCalledWith(
      reference,
      { limit: 1 },
      "confirmed",
    );
  });

  it("returns null when the polling timeout expires", async () => {
    vi.useFakeTimers();

    const getSignaturesForAddress = vi.fn().mockResolvedValue([]);
    const result = findSignatureByReference(
      { getSignaturesForAddress },
      reference,
      { timeoutMs: 5000 },
    );

    await vi.advanceTimersByTimeAsync(5000);

    await expect(result).resolves.toBeNull();
    expect(getSignaturesForAddress).toHaveBeenCalledTimes(3);
  });

  it("ignores failed signatures and keeps polling", async () => {
    vi.useFakeTimers();

    const getSignaturesForAddress = vi.fn()
      .mockResolvedValueOnce([
        signatureInfo(
          "failed-signature",
          "confirmed",
          { InstructionError: [0, "Custom"] },
        ),
      ])
      .mockResolvedValueOnce([
        signatureInfo("successful-signature", "finalized"),
      ]);

    const result = findSignatureByReference(
      { getSignaturesForAddress },
      reference,
    );

    await vi.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toBe("successful-signature");
    expect(getSignaturesForAddress).toHaveBeenCalledTimes(2);
  });

  it("stops polling when aborted", async () => {
    vi.useFakeTimers();

    const controller = new AbortController();
    const getSignaturesForAddress = vi.fn().mockResolvedValue([]);
    const result = findSignatureByReference(
      { getSignaturesForAddress },
      reference,
      { signal: controller.signal },
    );

    await Promise.resolve();
    controller.abort();

    await expect(result).resolves.toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(getSignaturesForAddress).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
