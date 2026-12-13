import { PublicKey } from "@solana/web3.js";
import { BPF_LOADER_UPGRADEABLE_ID } from "./pda.js";

export interface ProgramDataSummary {
  lastDeployedSlot: bigint;
  upgradeAuthority: PublicKey | null;
}

export function decodeProgramAccount(data: Buffer): PublicKey {
  if (data.length !== 36 || data.readUInt32LE(0) !== 2) {
    throw new Error("Program account has an invalid upgradeable loader layout");
  }
  return new PublicKey(data.subarray(4, 36));
}

export function decodeProgramDataAccount(data: Buffer): ProgramDataSummary {
  if (data.length < 13 || data.readUInt32LE(0) !== 3) {
    throw new Error("ProgramData account has an invalid upgradeable loader layout");
  }
  const authorityTag = data.readUInt8(12);
  if (authorityTag !== 0 && authorityTag !== 1) {
    throw new Error("ProgramData account has an invalid upgrade authority option");
  }
  if (authorityTag === 1 && data.length < 45) {
    throw new Error("ProgramData account is missing its upgrade authority");
  }
  return {
    lastDeployedSlot: data.readBigUInt64LE(4),
    upgradeAuthority: authorityTag === 1 ? new PublicKey(data.subarray(13, 45)) : null,
  };
}

export function assertUpgradeableLoaderOwner(owner: PublicKey): void {
  if (!owner.equals(BPF_LOADER_UPGRADEABLE_ID)) {
    throw new Error("Account is not owned by the upgradeable loader");
  }
}

export function customerCreditLayout(dataLength: number): "new" | "old" {
  if (dataLength === 61) return "new";
  if (dataLength === 57) return "old";
  throw new Error(`Customer credit account has unsupported data length ${dataLength}`);
}
