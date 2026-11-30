import type { Metadata } from "next";
import "../globals.css";
import { SolanaWalletProvider } from "../src/components/SolanaWalletProvider";

export const metadata: Metadata = {
  title: "BNPL on Solana Pay",
  description: "Project skeleton for BNPL on Solana Pay",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <SolanaWalletProvider>{children}</SolanaWalletProvider>
      </body>
    </html>
  );
}
