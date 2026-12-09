
"use client";

import { useMemo } from "react";
import type { ReactNode } from "react";

import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";

import {
  WalletModalProvider,
} from "@solana/wallet-adapter-react-ui";

import type {
  Adapter,
} from "@solana/wallet-adapter-base";

import { clusterApiUrl } from "@solana/web3.js";

import "@solana/wallet-adapter-react-ui/styles.css";

/**
 * BNPL on Solana Pay
 *
 * Frontend developer: George Tsolos
 *
 * Uses Wallet Standard discovery instead of
 * the aggregate wallet adapter package.
 *
 * Phantom is discovered automatically when
 * the browser extension is available.
 */

export function SolanaWalletProvider({
  children,
}: {
  children: ReactNode;
}) {
  const endpoint = useMemo(
    () =>
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
      clusterApiUrl("devnet"),
    []
  );

  const wallets = useMemo<Adapter[]>(
    () => [],
    []
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider
        wallets={wallets}
        autoConnect
      >
        <WalletModalProvider>
          {children}
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
