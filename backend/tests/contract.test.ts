import { describe, expect, it } from "vitest";
import { PROGRAM_ID, errorCodes, instructions, pdaSeeds } from "../src/chain/contract.js";

describe("program contract", () => {
  it("matches the PR 3 program identity and seeds", () => {
    expect(PROGRAM_ID).toBe("4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM");
    expect(pdaSeeds).toEqual({ pool: ["pool"], credit: ["credit", "customer"], merchant: ["merchant", "merchant_wallet"], purchase: ["purchase", "customer", "purchase_id"] });
  });

  it("lists the exact instruction arguments and error numbering", () => {
    expect(instructions.authorize_purchase).toEqual(["amount:u64", "purchase_id:[u8;16]"]);
    expect(instructions.repay_purchase).toEqual(["amount:u64", "purchase_id:[u8;16]"]);
    expect(instructions.mark_overdue).toEqual(["purchase_id:[u8;16]"]);
    expect(errorCodes.PoolAlreadyInitialized).toBe(6000);
    expect(errorCodes.PurchaseNotOverdue).toBe(6025);
  });
});
