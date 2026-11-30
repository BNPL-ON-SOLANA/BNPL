import { LaneCard } from "../src/components/LaneCard";
import { ConnectWalletButton } from "../src/components/ConnectWalletButton";

export default function HomePage() {
  return (
    <main className="page-shell">
      <div className="hero">
        <p className="eyebrow">BNPL on Solana Pay</p>
        <h1>Checkout skeleton</h1>
        <p>Customer and merchant screens will be built here after the shared specification is agreed.</p>
        <p>Connect wallet</p>
        <ConnectWalletButton />
      </div>
      <div className="card-grid">
        <LaneCard title="Customer" description="Customer pages are ready for the next screen work." />
        <LaneCard title="Merchant" description="Merchant pages are ready for the next screen work." />
      </div>
    </main>
  );
}
