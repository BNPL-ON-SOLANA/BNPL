import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { BPF_LOADER_UPGRADEABLE_ID } from "../src/chain/pda.js";
import { assertUpgradeableLoaderOwner, customerCreditLayout, decodeProgramAccount, decodeProgramDataAccount } from "../src/chain/deployed-program.js";

describe("deployed program account layouts", () => {
  it("reads the program data address from the loader program account", () => {
    const data = Buffer.alloc(36);
    data.writeUInt32LE(2);
    const programDataAddress = new PublicKey("11111111111111111111111111111111");
    programDataAddress.toBuffer().copy(data, 4);
    expect(decodeProgramAccount(data)).toEqual(programDataAddress);
  });

  it("reads the upgrade authority and last deployed slot", () => {
    const data = Buffer.alloc(45);
    data.writeUInt32LE(3);
    data.writeBigUInt64LE(1234n, 4);
    data.writeUInt8(1, 12);
    const authority = new PublicKey("BPFLoaderUpgradeab1eCPJ8u2gE6K7fQw5sT4rY3xZ");
    authority.toBuffer().copy(data, 13);
    expect(decodeProgramDataAccount(data)).toMatchObject({ lastDeployedSlot: 1234n, upgradeAuthority: authority });
  });

  it("validates program ownership and customer credit data lengths", () => {
    expect(() => assertUpgradeableLoaderOwner(BPF_LOADER_UPGRADEABLE_ID)).not.toThrow();
    expect(customerCreditLayout(61)).toBe("new");
    expect(customerCreditLayout(57)).toBe("old");
    expect(() => customerCreditLayout(60)).toThrow("unsupported data length 60");
  });
});
