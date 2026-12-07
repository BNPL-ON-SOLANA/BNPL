
import type { Metadata } from "next";
import "../globals.css";

import { SolanaWalletProvider } from "../src/components/SolanaWalletProvider";
import { SiteHeader } from "../src/components/SiteHeader";

export const metadata: Metadata = {
  title: "BNPL on Solana Pay",
  description:
    "A decentralized Buy Now, Pay Later checkout prototype on Solana Devnet.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <SolanaWalletProvider>
          <div className="page-shell">
            <SiteHeader />
          </div>

          {children}
        </SolanaWalletProvider>
      </body>
    </html>
  );
}
