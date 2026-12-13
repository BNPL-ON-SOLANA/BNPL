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
  instructions: Array<{ name: string; args: Array<{ name: string }>; accounts: Array<{ name: string }> }>;
  errors: Array<{ name: string; code: number }>;
};

const readIdl = (): Idl => {
  assert.ok(existsSync(idlFile), "target/idl/bnpl_program.json missing: run `anchor build` first");
  return JSON.parse(readFileSync(idlFile, "utf8")) as Idl;
};
const ix = (name: string) => readIdl().instructions.find((i) => i.name === name);

describe("BNPL program LiteSVM contract (spec: Capstone Deliverable 2)", () => {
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

  it("exports exactly the spec's instructions plus the two documented additions", () => {
    const names = new Set(readIdl().instructions.map((i) => i.name));
    const spec = ["initialize_pool", "create_customer_credit", "set_credit_limit", "register_merchant", "deposit_liquidity", "withdraw_liquidity", "authorize_purchase", "repay_purchase"];
    const additions = ["set_merchant_active", "mark_overdue"]; // merchant approval, due-date enforcement
    for (const name of [...spec, ...additions]) assert.ok(names.has(name), `missing ${name}`);
    assert.equal(names.size, 10, "unexpected extra or missing instructions (refund/cancel are out of scope)");
  });

  it("keeps the spec's handler arguments", () => {
    const args = (n: string) => ix(n)?.args.map((a) => a.name);
    assert.deepEqual(args("initialize_pool"), ["repayment_period_seconds", "minimum_liquidity_reserve"]);
    assert.deepEqual(args("create_customer_credit"), []);
    assert.deepEqual(args("set_credit_limit"), ["new_limit"]);
    assert.deepEqual(args("register_merchant"), []);
    assert.deepEqual(args("deposit_liquidity"), ["amount"]);
    assert.deepEqual(args("withdraw_liquidity"), ["amount"]);
    assert.deepEqual(args("authorize_purchase"), ["amount", "purchase_id"]);
    assert.deepEqual(args("repay_purchase"), ["amount", "purchase_id"]);
    assert.deepEqual(args("set_merchant_active"), ["active"]);
    assert.deepEqual(args("mark_overdue"), ["purchase_id"]);
  });

  it("pins the account layouts the backend and frontend build transactions from", () => {
    const accounts = (n: string) => ix(n)?.accounts.map((a) => a.name);
    assert.deepEqual(accounts("initialize_pool"), ["admin", "pool_config", "settlement_mint", "vault_token_account", "system_program", "token_program", "associated_token_program", "program_data"]);
    assert.deepEqual(accounts("create_customer_credit"), ["customer", "customer_credit", "system_program"]);
    assert.deepEqual(accounts("set_credit_limit"), ["admin", "pool_config", "customer", "customer_credit"]);
    assert.deepEqual(accounts("register_merchant"), ["merchant", "merchant_account", "system_program"]);
    assert.deepEqual(accounts("set_merchant_active"), ["admin", "pool_config", "merchant", "merchant_account"]);
    assert.deepEqual(accounts("deposit_liquidity"), ["provider", "pool_config", "vault_token_account", "provider_token_account", "settlement_mint", "token_program"]);
    assert.deepEqual(accounts("withdraw_liquidity"), ["admin", "pool_config", "vault_token_account", "recipient_token_account", "settlement_mint", "token_program"]);
    assert.deepEqual(accounts("authorize_purchase"), ["customer", "pool_config", "customer_credit", "merchant", "merchant_account", "purchase_record", "vault_token_account", "merchant_token_account", "settlement_mint", "clock", "system_program", "token_program"]);
    assert.deepEqual(accounts("repay_purchase"), ["customer", "pool_config", "customer_credit", "purchase_record", "customer_token_account", "vault_token_account", "settlement_mint", "token_program"]);
    assert.deepEqual(accounts("mark_overdue"), ["caller", "customer", "customer_credit", "purchase_record", "clock"]);
  });

  it("exports every spec error with stable codes", () => {
    const errors = new Map(readIdl().errors.map((item) => [item.name, item.code]));
    const expected = [
      "PoolAlreadyInitialized", "InvalidRepaymentPeriod", "CustomerAccountAlreadyExists", "UnauthorizedCreditLimitUpdate",
      "CreditLimitBelowUsedCredit", "MerchantAccountAlreadyExists", "InvalidLiquidityAmount", "UnauthorizedLiquidityWithdrawal",
      "InsufficientWithdrawableLiquidity", "InvalidTokenAccount", "InvalidPurchaseAmount", "WrongCustomer", "MerchantNotRegistered",
      "CreditLimitExceeded", "InsufficientVaultLiquidity", "InvalidSettlementAccount", "DuplicatePurchase", "WrongRepayer",
      "InvalidRepaymentAmount", "RepaymentExceedsDebt", "InvalidCustomerTokenAccount", "MathOverflow",
      // additions beyond the spec
      "UnauthorizedMerchantUpdate", "CustomerHasOverduePurchase", "PurchaseNotOutstanding", "PurchaseNotOverdue","UnauthorizedPoolInitialization",
    ];
    expected.forEach((name, i) => assert.equal(errors.get(name), 6000 + i, `error ${name}`));
    assert.equal(errors.get("UnauthorizedPoolInitialization"), 6026);
    assert.equal(errors.size, 27, "unexpected extra errors");
  });
});
