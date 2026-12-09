import { accountDiscriminator, instructionDiscriminator } from "./pda.js";
import { instructionAccounts, instructions } from "./contract.js";

export interface IdlLike { instructions?: Array<{ name: string; args?: Array<{ name: string; type: unknown }>; accounts?: Array<{ name: string }>; discriminator?: number[] }>; accounts?: Array<{ name: string; discriminator?: number[] }>; }

export function normalizeIdlType(type: unknown): string {
  if (typeof type === "string") return type;
  if (type && typeof type === "object" && "array" in type) {
    const value = (type as { array: [unknown, number] }).array;
    if (Array.isArray(value) && value.length === 2) return `[${normalizeIdlType(value[0])};${value[1]}]`;
  }
  return JSON.stringify(type);
}

function normalizeAccountName(name: string) { return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`); }

export function compareIdl(idl: IdlLike): string[] {
  const differences: string[] = [];
  const idlInstructions = idl.instructions ?? [];
  for (const name of Object.keys(instructions)) {
    const item = idlInstructions.find((candidate) => candidate.name === name);
    if (!item) { differences.push(`missing instruction ${name}`); continue; }
    const expectedArgs = instructions[name as keyof typeof instructions];
    const actualArgs = (item.args ?? []).map((arg) => `${arg.name}:${normalizeIdlType(arg.type)}`);
    if (JSON.stringify(expectedArgs) !== JSON.stringify(actualArgs)) differences.push(`args differ for ${name}`);
    if (item.discriminator && Buffer.from(item.discriminator).compare(instructionDiscriminator(name)) !== 0) differences.push(`discriminator differs for ${name}`);
    const actualAccounts = (item.accounts ?? []).map((account) => normalizeAccountName(account.name));
    if (JSON.stringify(instructionAccounts[name as keyof typeof instructionAccounts]) !== JSON.stringify(actualAccounts)) differences.push(`account order differs for ${name}`);
  }
  for (const account of idl.accounts ?? []) {
    if (!["PoolConfig", "CustomerCreditAccount", "MerchantAccount", "PurchaseRecord"].includes(account.name)) continue;
    if (account.discriminator && Buffer.from(account.discriminator).compare(accountDiscriminator(account.name)) !== 0) differences.push(`discriminator differs for account ${account.name}`);
  }
  return differences;
}
