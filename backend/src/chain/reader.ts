import { PublicKey } from "@solana/web3.js";
import type { CustomerCreditAccount, MerchantAccount, PoolConfig } from "./contract.js";

export interface ChainReader {
  getCreditAccount(customer: PublicKey): Promise<CustomerCreditAccount | null>;
  getPoolConfig(): Promise<PoolConfig>;
  getMerchantAccount(merchant: PublicKey): Promise<MerchantAccount | null>;
}

export class MockChainReader implements ChainReader {
  constructor(
    private readonly credit: CustomerCreditAccount | null = {
      owner: "11111111111111111111111111111111",
      credit_limit: 1_000n,
      used_credit: 0n,
    },
    private readonly vaultBalance = 1_000_000n,
  ) {}

  async getCreditAccount(_customer: PublicKey) { return this.credit; }
  async getPoolConfig() { return { admin: "11111111111111111111111111111111", vault: this.vaultBalance.toString() }; }
  async getMerchantAccount(_merchant: PublicKey) { return { owner: "11111111111111111111111111111111", active: true }; }
}

export class RealChainReader implements ChainReader {
  async getCreditAccount(_customer: PublicKey): Promise<CustomerCreditAccount | null> { throw new Error("Real chain reader requires the published program IDL"); }
  async getPoolConfig(): Promise<PoolConfig> { throw new Error("Real chain reader requires the published program IDL"); }
  async getMerchantAccount(_merchant: PublicKey): Promise<MerchantAccount | null> { throw new Error("Real chain reader requires the published program IDL"); }
}
