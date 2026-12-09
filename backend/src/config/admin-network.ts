export const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export function isAllowedAdminRpc(rpcUrl: string, genesisHash: string): boolean {
  const hostname = new URL(rpcUrl).hostname;
  return hostname === "localhost" || hostname === "127.0.0.1" || genesisHash === DEVNET_GENESIS_HASH;
}
