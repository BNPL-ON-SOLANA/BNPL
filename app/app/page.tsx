
import Link from "next/link";

export default function HomePage() {
  return (
    <main className="page-shell">
      <section className="hero">
        <p className="eyebrow">
          DECENTRALIZED PAYMENTS
        </p>

        <h1>
          Buy now. Pay later. On Solana.
        </h1>

        <p className="hero-description">
          A blockchain-powered checkout experience
          connecting customers and merchants.
        </p>

        <p className="prototype-notice">
          Educational prototype. Test funds only.
        </p>
      </section>

      <section
        className="home-dashboard-grid"
        aria-label="Choose your dashboard"
      >
        <Link
          href="/customer"
          className="home-dashboard-card"
        >
          <span className="dashboard-icon" aria-hidden="true">
            👤
          </span>

          <h2>Customer</h2>

          <p>
            Manage your credit, view purchases
            and track repayments.
          </p>

          <span className="dashboard-link">
            Customer dashboard →
          </span>
        </Link>

        <Link
          href="/merchant"
          className="home-dashboard-card"
        >
          <span className="dashboard-icon" aria-hidden="true">
            🏪
          </span>

          <h2>Merchant</h2>

          <p>
            Create payment requests and monitor
            your transactions.
          </p>

          <span className="dashboard-link">
            Merchant dashboard →
          </span>
        </Link>
      </section>

      <section
        className="home-info-grid"
        aria-label="Platform information"
      >
        <div>
          <h3>Solana</h3>
          <p>Blockchain</p>
        </div>

        <div>
          <h3>Phantom</h3>
          <p>Wallet</p>
        </div>

        <div>
          <h3>Devnet</h3>
          <p>Network</p>
        </div>

        <div>
          <h3>BNPL</h3>
          <p>Payment solution</p>
        </div>
      </section>
    </main>
  );
}
