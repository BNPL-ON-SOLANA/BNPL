import type {
  Connection,
  ConfirmedSignatureInfo,
  PublicKey,
} from "@solana/web3.js";

const POLL_INTERVAL_MS = 2000;
const DEFAULT_TIMEOUT_MS = 120_000;

const ABORTED = Symbol("aborted");

type SignatureLookup = Pick<Connection, "getSignaturesForAddress">;

export interface FindSignatureOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

function waitForNextPoll(
  milliseconds: number,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const finish = (continuePolling: boolean) => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      resolve(continuePolling);
    };

    const onAbort = () => finish(false);
    const timeout = setTimeout(() => finish(true), milliseconds);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function getSignaturesUnlessAborted(
  connection: SignatureLookup,
  reference: PublicKey,
  signal?: AbortSignal,
): Promise<ConfirmedSignatureInfo[] | typeof ABORTED> {
  if (!signal) {
    return connection.getSignaturesForAddress(
      reference,
      { limit: 1 },
      "confirmed",
    );
  }

  if (signal.aborted) {
    return ABORTED;
  }

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<typeof ABORTED>((resolve) => {
    onAbort = () => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([
      connection.getSignaturesForAddress(
        reference,
        { limit: 1 },
        "confirmed",
      ),
      aborted,
    ]);
  } finally {
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

export async function findSignatureByReference(
  connection: SignatureLookup,
  reference: PublicKey,
  options: FindSignatureOptions = {},
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new Error("timeoutMs must be a nonnegative finite number");
  }

  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const signatures = await getSignaturesUnlessAborted(
      connection,
      reference,
      options.signal,
    );

    if (signatures === ABORTED || options.signal?.aborted) {
      return null;
    }

    const confirmedSignature = signatures.find(
      (entry) =>
        (entry.confirmationStatus === "confirmed" ||
          entry.confirmationStatus === "finalized") &&
        entry.err === null,
    );

    if (confirmedSignature) {
      return confirmedSignature.signature;
    }

    const remainingMs = deadline - Date.now();
    if (
      remainingMs <= 0 ||
      !(await waitForNextPoll(
        Math.min(POLL_INTERVAL_MS, remainingMs),
        options.signal,
      ))
    ) {
      return null;
    }
  }

  return null;
}
