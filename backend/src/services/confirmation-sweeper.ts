import { PublicKey } from "@solana/web3.js";
import { confirmOrder } from "./confirm-order.js";
import type { PurchaseStore } from "./purchase-store.js";
import type { ChainReader } from "../chain/reader.js";

export interface ConfirmationSweeperOptions {
  store: PurchaseStore;
  reader: ChainReader;
  clock: () => number;
  intervalSeconds: number;
  logger?: Pick<Console, "info" | "error">;
}

export function createConfirmationSweeper(
  options: ConfirmationSweeperOptions,
) {
  let running = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const logger = options.logger ?? console;

  async function sweepOnce(): Promise<void> {
    if (running) return;
    running = true;

    try {
      const now = options.clock();
      const orders = options.store.listPendingOrdersWithinGrace(now);

      for (const order of orders) {
        try {
          const signature = await options.reader.findSignatureForReference(
            new PublicKey(order.reference),
          );
          if (!signature) continue;

          await confirmOrder(order.reference, signature, {
            store: options.store,
            reader: options.reader,
            chainMode: "real",
            now,
          });
          logger.info("Purchase confirmation sweep confirmed");
        } catch (error) {
          const code =
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            typeof error.code === "string"
              ? error.code
              : "CONFIRMATION_FAILED";
          logger.error(`Purchase confirmation sweep failed: ${code}`);
        }
      }
    } catch (error) {
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : "CONFIRMATION_FAILED";
      logger.error(`Purchase confirmation sweep failed: ${code}`);
    } finally {
      running = false;
    }
  }

  return {
    sweepOnce,
    start() {
      if (timer) return;
      timer = setInterval(
        () => void sweepOnce(),
        options.intervalSeconds * 1000,
      );
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = undefined;
    },
  };
}
