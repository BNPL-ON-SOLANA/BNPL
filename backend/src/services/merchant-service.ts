import { PublicKey } from "@solana/web3.js";

export interface Merchant {
  id: string;
  label: string;
  icon: string;
  wallet: PublicKey;
  registered: boolean;
}

const mockMerchant: Merchant = {
  id: "demo-merchant",
  label: "Demo BNPL Merchant",
  icon: "https://example.com/icon.png",
  wallet: new PublicKey("11111111111111111111111111111111"),
  registered: true,
};

export class MerchantService {
  private readonly merchants = new Map([[mockMerchant.id, mockMerchant]]);

  findById(id: string): Merchant | undefined {
    return this.merchants.get(id);
  }
}
