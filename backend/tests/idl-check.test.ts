import { describe, expect, it } from "vitest";
import { accountDiscriminator, instructionDiscriminator } from "../src/chain/pda.js";
import { compareIdl } from "../src/chain/idl-check.js";
import { instructionAccounts, instructions } from "../src/chain/contract.js";

function fixture() {
  return {
    instructions: Object.entries(instructions).map(([name, args]) => ({
      name,
      args: args.map((arg) => { const [argName, type] = arg.split(":"); return { name: argName, type: type.startsWith("[u8;") ? { array: ["u8", Number(type.slice(4, -1))] } : type }; }),
      accounts: instructionAccounts[name as keyof typeof instructionAccounts].map((account) => ({ name: account })),
      discriminator: Array.from(instructionDiscriminator(name)),
    })),
    accounts: ["PoolConfig", "CustomerCreditAccount", "MerchantAccount", "PurchaseRecord"].map((name) => ({ name, discriminator: Array.from(accountDiscriminator(name)) })),
  };
}

describe("IDL comparison", () => {
  it("reports no differences for a matching fixture", () => {
    expect(compareIdl(fixture())).toEqual([]);
  });

  it("reports changed arguments and swapped accounts", () => {
    const changed = fixture();
    changed.instructions.find((item) => item.name === "authorize_purchase")!.args![0].type = "u128";
    const accounts = changed.instructions.find((item) => item.name === "authorize_purchase")!.accounts!;
    [accounts[0], accounts[1]] = [accounts[1], accounts[0]];
    const differences = compareIdl(changed);
    expect(differences).toContain("args differ for authorize_purchase");
    expect(differences).toContain("account order differs for authorize_purchase");
  });
});
