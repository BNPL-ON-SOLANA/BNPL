
"use client";

/**
 * BNPL on Solana Pay
 * Backend-connected customer dashboard
 * Frontend developer: George Tsolos
 *
 * Read-only backend integration.
 * All amounts are raw backend units.
 */

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import {
  ConnectWalletButton,
} from "../../src/components/ConnectWalletButton";

import {
  getBackendCustomerCredit,
  getBackendCustomerPurchases,
  calculateAvailableCredit,
  calculateCreditUtilization,
  formatRawAmount,
  formatBackendDate,
  getApiErrorMessage,
} from "../../src/lib/api/client";

import type {
  BackendCreditResponse,
  BackendPurchase,
} from "../../src/types/backend";

interface CustomerData {
  credit: BackendCreditResponse;
  purchases: BackendPurchase[];
  updatedAt: string;
}

export default function BackendCustomerDashboard() {
  const { connected, publicKey } = useWallet();

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const walletAddress =
    connected && publicKey
      ? publicKey.toBase58()
      : "";

  return (
    <main className="page-shell customer-dashboard">
      <section className="customer-heading">
        <p className="eyebrow">CUSTOMER PORTAL</p>

        <h1>Customer dashboard</h1>

        <p className="customer-muted">
          View your credit account and purchases
          through the BNPL backend.
        </p>

        <span className="customer-demo-badge">
          BACKEND MODE - DEVELOPMENT PROTOTYPE
        </span>
      </section>

      <div className="customer-notice">
        Connected to the development backend.
        Amounts are raw integer units, not USDC.
        No real loans or token transfers are performed
        by this dashboard.
      </div>

      {!mounted ? (
        <section className="customer-panel">
          <p>Loading customer dashboard...</p>
        </section>
      ) : !walletAddress ? (
        <section className="customer-panel customer-empty">
          <h2>Connect your wallet</h2>

          <p className="customer-muted">
            Connect Phantom to view your backend
            customer account.
          </p>

          <ConnectWalletButton />
        </section>
      ) : (
        <CustomerAccountView
          key={walletAddress}
          walletAddress={walletAddress}
        />
      )}
    </main>
  );
}

function CustomerAccountView({
  walletAddress,
}: {
  walletAddress: string;
}) {
  const [data, setData] =
    useState<CustomerData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] =
    useState(0);

  useEffect(() => {
    let active = true;

    async function loadAccount() {
      setLoading(true);
      setError("");
      setData(null);

      try {
        const [credit, history] =
          await Promise.all([
            getBackendCustomerCredit(walletAddress),
            getBackendCustomerPurchases(walletAddress),
          ]);

        // Validate credit amounts before rendering.
        formatRawAmount(credit.creditLimit);
        formatRawAmount(credit.usedCredit);

        calculateAvailableCredit(credit);

        if (!Array.isArray(history.purchases)) {
          throw new Error(
            "Invalid purchase history response.",
          );
        }

        // Validate purchase data.
        for (const purchase of history.purchases) {
          if (purchase.customer !== walletAddress) {
            throw new Error(
              "Purchase customer does not match the selected wallet.",
            );
          }

          formatRawAmount(purchase.originalAmount);
          formatRawAmount(purchase.outstandingDebt);
          formatRawAmount(purchase.amountRepaid);
        }

        if (active) {
          setData({
            credit,
            purchases: history.purchases,
            updatedAt: new Date().toISOString(),
          });
        }
      } catch (err: unknown) {
        if (active) {
          setError(getApiErrorMessage(err));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadAccount();

    return () => {
      active = false;
    };
  }, [walletAddress, refreshVersion]);

  const availableCredit = data
    ? calculateAvailableCredit(data.credit)
    : "0";

  const utilization = data
    ? calculateCreditUtilization(data.credit)
    : 0;

  const outstandingDebt = data
    ? data.purchases.reduce(
        (total, purchase) =>
          total + BigInt(purchase.outstandingDebt),
        BigInt(0),
      ).toString()
    : "0";

  return (
    <>
      <section className="customer-panel">
        <div className="customer-section-header">
          <h2>Backend customer account</h2>

          <button
            type="button"
            className="customer-button customer-button-secondary"
            disabled={loading}
            onClick={() =>
              setRefreshVersion((value) => value + 1)
            }
          >
            {loading ? "Loading..." : "Refresh account"}
          </button>
        </div>

        <p className="customer-muted">
          Connected wallet
        </p>

        <p className="customer-wallet-address">
          {walletAddress}
        </p>

        {data && (
          <p className="customer-muted">
            Last updated:{" "}
            {new Date(data.updatedAt).toLocaleString()}
          </p>
        )}
      </section>

      {loading && (
        <section
          className="customer-panel"
          role="status"
        >
          <p>Loading account from the backend...</p>
        </section>
      )}

      {error && (
        <div className="customer-error" role="alert">
          <strong>Unable to load backend account</strong>
          <p>{error}</p>
          <p>
            Check that the backend server is running
            on port 3000, then refresh your account.
          </p>
        </div>
      )}

      {data && !loading && (
        <>
          <section
            className="customer-metrics"
            aria-label="Backend credit overview"
          >
            <article className="customer-metric">
              <p>Credit limit</p>
              <strong>
                {formatRawAmount(data.credit.creditLimit)}
              </strong>
              <small>Backend credit allocation</small>
            </article>

            <article className="customer-metric">
              <p>Available credit</p>
              <strong className="customer-positive">
                {formatRawAmount(availableCredit)}
              </strong>
              <small>Limit minus used credit</small>
            </article>

            <article className="customer-metric">
              <p>Used credit</p>
              <strong className="customer-warning">
                {formatRawAmount(data.credit.usedCredit)}
              </strong>
              <small>Reported by the backend</small>
            </article>

            <article className="customer-metric">
              <p>Outstanding purchase debt</p>
              <strong className="customer-accent">
                {formatRawAmount(outstandingDebt)}
              </strong>
              <small>Total from purchase records</small>
            </article>
          </section>

          {data.credit.usedCredit !== outstandingDebt && (
            <div className="customer-notice">
              Backend used credit and outstanding
              purchase debt differ. These values are
              displayed separately and have not been
              reconciled.
            </div>
          )}

          <section className="customer-panel">
            <div className="customer-section-header">
              <h2>Credit utilization</h2>

              <strong className="customer-accent">
                {utilization.toFixed(2)}%
              </strong>
            </div>

            <div
              className="customer-progress"
              role="progressbar"
              aria-label="Credit utilization"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={utilization}
            >
              <div
                className="customer-progress-fill"
                style={{
                  width: `${utilization}%`,
                }}
              />
            </div>

            <p className="customer-muted">
              {formatRawAmount(data.credit.usedCredit)}
              {" used of "}
              {formatRawAmount(data.credit.creditLimit)}
            </p>
          </section>

          <section className="customer-panel">
            <div className="customer-section-header">
              <h2>Purchase history</h2>

              <span className="customer-muted">
                {data.purchases.length} purchase(s)
              </span>
            </div>

            {data.purchases.length === 0 ? (
              <div className="customer-empty">
                <h3>No backend purchases yet</h3>

                <p className="customer-muted">
                  Confirmed purchases associated with
                  this wallet will appear here.
                </p>
              </div>
            ) : (
              <div className="customer-list">
                {data.purchases.map((purchase) => (
                  <PurchaseCard
                    key={purchase.purchaseId}
                    purchase={purchase}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="customer-panel">
            <h2>Repayments</h2>

            <div className="customer-notice">
              Backend repayment functionality is
              not available yet. Purchase balances
              and due dates are read-only.
            </div>

            <button
              type="button"
              className="customer-button customer-button-primary"
              disabled
            >
              Backend repayment unavailable
            </button>

            <p className="customer-muted">
              Switch to Local mock mode to demonstrate
              the simulated installment repayment flow.
              Mock repayments do not change backend data.
            </p>
          </section>
        </>
      )}
    </>
  );
}

function PurchaseCard({
  purchase,
}: {
  purchase: BackendPurchase;
}) {
  return (
    <article
      className="customer-panel"
      style={{ overflowWrap: "anywhere" }}
    >
      <div className="customer-section-header">
        <h3>Purchase</h3>

        <span className="customer-status">
          {purchase.status}
        </span>
      </div>

      <p className="customer-muted">
        Purchase ID: {purchase.purchaseId}
      </p>

      <p className="customer-muted">
        Merchant: {purchase.merchant}
      </p>

      <div className="customer-metrics">
        <article className="customer-metric">
          <p>Original amount</p>
          <strong>
            {formatRawAmount(purchase.originalAmount)}
          </strong>
        </article>

        <article className="customer-metric">
          <p>Outstanding debt</p>
          <strong className="customer-warning">
            {formatRawAmount(purchase.outstandingDebt)}
          </strong>
        </article>

        <article className="customer-metric">
          <p>Amount repaid</p>
          <strong className="customer-positive">
            {formatRawAmount(purchase.amountRepaid)}
          </strong>
        </article>
      </div>

      <p>
        <strong>Due date: </strong>
        {formatBackendDate(purchase.dueAt)}
      </p>

      <details>
        <summary>Backend confirmation details</summary>

        <p className="customer-muted">
          Confirmation identifier:
          {" "}{purchase.signature}
        </p>

        <p className="customer-muted">
          Development confirmations may contain
          simulated signatures.
        </p>
      </details>
    </article>
  );
}
