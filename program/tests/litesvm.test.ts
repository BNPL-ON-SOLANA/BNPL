import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { address, createClient } from "@solana/kit";
import { litesvm } from "@solana/kit-plugin-litesvm";
import { generatedSigner } from "@solana/kit-plugin-signer";

// Run from the Anchor workspace root (`program/`), after `anchor build`.
const binary = resolve("target/deploy/bnpl_program.so");
const idlFile = resolve("target/idl/bnpl_program.json");
const libFile = resolve("programs/bnpl_program/src/lib.rs");
const anchorToml = resolve("Anchor.toml");

type Idl = {
  address: string;
  instructions: Array<{ name: string; args: Array<{ name: string }> }>;
  errors: Array<{ name: string; code: number }>;
};

const readIdl = (): Idl => {
  assert.ok(existsSync(idlFile), "target/idl/bnpl_program.json missing: run `anchor build` first");
  return JSON.parse(readFileSync(idlFile, "utf8")) as Idl;
};

describe("BNPL program LiteSVM contract", () => {
  it("program id is consistent across IDL, lib.rs and Anchor.toml", () => {
    const idl = readIdl();
    if (existsSync(libFile)) {
      const declared = /declare_id!\(\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"\s*\)/.exec(readFileSync(libFile, "utf8"))?.[1];
      assert.equal(declared, idl.address, "declare_id! in lib.rs differs from the built IDL: rebuild, or fix the id");
    }
    if (existsSync(anchorToml)) {
      const ids = [...readFileSync(anchorToml, "utf8").matchAll(/^\s*bnpl_program\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);
      for (const id of ids) assert.equal(id, idl.address, "Anchor.toml program id differs from the IDL");
    }
  });

  it("loads the compiled program into an in-process Solana VM", async () => {
    assert.ok(existsSync(binary), "target/deploy/bnpl_program.so missing: run `anchor build` first");
    const programId = address(readIdl().address);
    const client = await createClient().use(generatedSigner()).use(litesvm());
    client.svm.addProgramFromFile(programId, binary);

    assert.equal(typeof client.svm.latestBlockhash(), "string");
    const { value } = await client.rpc.getAccountInfo(programId).send();
    assert.ok(value, "program account not found at the IDL address");
    assert.equal(value.executable, true, "loaded account is not executable");
  });

  it("exports every lifecycle instruction", () => {
    const names = new Set(readIdl().instructions.map((item) => item.name));
    for (const name of ["initialize_pool", "create_customer_credit_account", "set_credit_limit", "register_merchant", "authorize_purchase", "repay", "refund_purchase", "cancel_purchase", "deposit_liquidity", "withdraw_liquidity"]) {
      assert.ok(names.has(name), `missing ${name}`);
    }
    assert.equal(names.size, 10, "unexpected extra or missing instructions");
  });

  it("keeps stable instruction argument names", () => {
    // Clients derive the purchase PDA from `id`; a rename here silently breaks them.
    const args = (n: string) => readIdl().instructions.find((i) => i.name === n)?.args.map((a) => a.name);
    assert.deepEqual(args("authorize_purchase"), ["id", "amount", "term"]);
    assert.deepEqual(args("repay"), ["amount"]);
    assert.deepEqual(args("refund_purchase"), ["amount"]);
    assert.deepEqual(args("cancel_purchase"), []);
  });

  it("exports the failure checks with stable codes", () => {
    const errors = new Map(readIdl().errors.map((item) => [item.name, item.code]));
    const expected: Record<string, number> = {
      Unauthorized: 6000, InvalidAmount: 6001, CreditLimitExceeded: 6002, LimitBelowOutstandingDebt: 6003,
      MathOverflow: 6004, PurchaseNotActive: 6005, RepaymentExceedsDebt: 6006, RefundExceedsDebt: 6007,
      InvalidSettlementAccount: 6008, PurchaseCreditMismatch: 6009, InvalidDueDate: 6010,
    };
    for (const [name, code] of Object.entries(expected)) assert.equal(errors.get(name), code, `error ${name}`);
  });
});