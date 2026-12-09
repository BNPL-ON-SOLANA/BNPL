import { readFileSync } from "node:fs";
import { accountDiscriminator, instructionDiscriminator } from "../src/chain/pda.js";
import { instructionAccounts, instructions } from "../src/chain/contract.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npx tsx scripts/check-idl.ts path/to/bnpl_program.json");
  process.exitCode = 1;
} else {
  const idl = JSON.parse(readFileSync(file, "utf8")) as { instructions?: any[]; accounts?: any[] };
  const differences: string[] = [];
  const idlInstructions = idl.instructions ?? [];
  const names = Object.keys(instructions);
  for (const name of names) {
    const item = idlInstructions.find((candidate) => candidate.name === name);
    if (!item) { differences.push(`missing instruction ${name}`); continue; }
    const expectedArgs = instructions[name as keyof typeof instructions];
    const actualArgs = (item.args ?? []).map((arg: any) => `${arg.name}:${typeof arg.type === "string" ? arg.type : JSON.stringify(arg.type)}`);
    if (JSON.stringify(expectedArgs) !== JSON.stringify(actualArgs)) differences.push(`args differ for ${name}`);
    if (item.discriminator && Buffer.from(item.discriminator).compare(instructionDiscriminator(name)) !== 0) differences.push(`discriminator differs for ${name}`);
    const actualAccounts = (item.accounts ?? []).map((account: any) => account.name.replace(/[A-Z]/g, (letter: string) => `_${letter.toLowerCase()}`));
    if (JSON.stringify(instructionAccounts[name as keyof typeof instructionAccounts]) !== JSON.stringify(actualAccounts)) differences.push(`account order differs for ${name}`);
  }
  for (const account of idl.accounts ?? []) {
    if (!["PoolConfig", "CustomerCreditAccount", "MerchantAccount", "PurchaseRecord"].includes(account.name)) continue;
    if (account.discriminator && Buffer.from(account.discriminator).compare(accountDiscriminator(account.name)) !== 0) differences.push(`discriminator differs for account ${account.name}`);
  }
  if (differences.length) { console.log(differences.join("\n")); process.exitCode = 1; } else console.log("IDL matches the backend contract metadata");
}
