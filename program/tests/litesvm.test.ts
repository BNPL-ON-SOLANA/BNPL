import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { address, createClient } from "@solana/kit";
import { litesvm } from "@solana/kit-plugin-litesvm";
import { generatedSigner } from "@solana/kit-plugin-signer";

const binary = resolve("target/deploy/bnpl_program.so");
const idlFile = resolve("target/idl/bnpl_program.json");
const programId = "24zKj7k1WfNPZRTYWLXcbjegLXKauTgyw8cVBBLmNct2";

describe("BNPL program LiteSVM contract", () => {
  it("starts an in process Solana VM", async () => {
    assert.ok(existsSync(binary), "run anchor build first");
    const client = await createClient().use(generatedSigner()).use(litesvm());
    client.svm.addProgramFromFile(address(programId), binary);

    assert.equal(typeof client.svm.latestBlockhash(), "string");
  });

  it("exports every lifecycle instruction", () => {
    const idl = JSON.parse(readFileSync(idlFile, "utf8")) as { instructions: Array<{ name: string }> };
    const names = new Set(idl.instructions.map((item) => item.name));
    for (const name of ["initialize_pool", "create_customer_credit_account", "set_credit_limit", "register_merchant", "authorize_purchase", "repay", "refund_purchase", "cancel_purchase", "deposit_liquidity", "withdraw_liquidity"]) assert.ok(names.has(name), `missing ${name}`);
  });

  it("exports the failure checks", () => {
    const idl = JSON.parse(readFileSync(idlFile, "utf8")) as { errors: Array<{ name: string }> };
    const errors = new Set(idl.errors.map((item) => item.name));
    for (const name of ["CreditLimitExceeded", "Unauthorized", "RepaymentExceedsDebt", "RefundExceedsDebt", "MathOverflow"]) assert.ok(errors.has(name), `missing ${name}`);
  });
});
