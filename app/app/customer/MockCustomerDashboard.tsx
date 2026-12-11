
"use client";

/**
 * BNPL on Solana Pay
 * Customer Dashboard
 * Frontend Developer: George Tsolos
 *
 * Educational prototype.
 * All credit and repayments are simulated.
 */

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { ConnectWalletButton } from "../../src/components/ConnectWalletButton";

import {
  getMockCustomerAccount,
  makeMockRepayment,
  resetMockCustomerAccount,
  formatUSDC,
} from "../../src/lib/mock/customer";

import type {
  CustomerCreditAccount,
} from "../../src/types/customer";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default function CustomerPage() {
  const { publicKey, connected } = useWallet();

  const walletAddress =
    connected && publicKey
      ? publicKey.toBase58()
      : "";

  const [account, setAccount] =
    useState<CustomerCreditAccount | null>(null);

  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let active = true;

    setAccount(null);
    setMessage("");
    setError("");

    if (!walletAddress) {
      setLoading(false);

      return () => {
        active = false;
      };
    }

    setLoading(true);

    getMockCustomerAccount(walletAddress)
      .then((result) => {
        if (active) {
          setAccount(result);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load customer account."
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [walletAddress]);

  const currentAccount =
    account?.walletAddress === walletAddress
      ? account
      : null;

  const activePurchase =
    currentAccount?.purchases.find(
      (purchase) => purchase.status === "active"
    );

  const nextInstallment =
    activePurchase?.installments.find(
      (installment) => installment.status !== "paid"
    );

  const utilization =
    currentAccount &&
    currentAccount.creditLimitCents > 0
      ? Math.min(
          100,
          (currentAccount.outstandingBalanceCents /
            currentAccount.creditLimitCents) *
            100
        )
      : 0;

  async function handleRepayment() {
    if (
      !walletAddress ||
      !currentAccount ||
      !activePurchase ||
      !nextInstallment ||
      processing
    ) {
      return;
    }

    setProcessing(true);
    setMessage("");
    setError("");

    try {
      const result = await makeMockRepayment({
        walletAddress,
        purchaseId: activePurchase.id,
        installmentId: nextInstallment.id,
      });

      setAccount((previous) =>
        previous?.walletAddress === walletAddress
          ? result.account
          : previous
      );

      if (result.success) {
        setMessage(result.message);
      } else {
        setError(result.message);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Mock repayment failed."
      );
    } finally {
      setProcessing(false);
    }
  }

  async function handleReset() {
    if (!walletAddress || processing) {
      return;
    }

    setProcessing(true);
    setMessage("");
    setError("");

    try {
      const result =
        await resetMockCustomerAccount(walletAddress);

      setAccount((previous) =>
        previous?.walletAddress === walletAddress
          ? result
          : previous
      );

      setMessage("Demonstration account reset.");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reset account."
      );
    } finally {
      setProcessing(false);
    }
  }

  return (
    <main className="page-shell customer-dashboard">
      <section className="customer-heading">
        <p className="eyebrow">CUSTOMER PORTAL</p>

        <h1>Customer dashboard</h1>

        <p className="customer-muted">
          Manage your credit, purchases and repayments.
        </p>

        <span className="customer-demo-badge">
          MOCK MODE - DEVNET PROTOTYPE
        </span>
      </section>

      <div className="customer-notice">
        Educational prototype. All balances and
        repayments are simulated. No real funds,
        loans or blockchain transactions.
      </div>

      {!mounted ? (
        <section className="customer-panel">
          <p>Loading customer dashboard...</p>
        </section>
      ) : !walletAddress ? (
        <section className="customer-panel customer-empty">
          <h2>Connect your wallet</h2>

          <p className="customer-muted">
            Connect Phantom to access your
            demonstration credit account.
          </p>

          <ConnectWalletButton />
        </section>
      ) : (
        <>
          <section className="customer-panel">
            <p className="customer-muted">
              Connected wallet
            </p>

            <p className="customer-wallet-address">
              {walletAddress}
            </p>
          </section>

          {error && (
            <div className="customer-error" role="alert">
              {error}
            </div>
          )}

          {message && (
            <div className="customer-success" role="status">
              {message}
            </div>
          )}

          {loading && (
            <section className="customer-panel">
              <p>Loading your credit account...</p>
            </section>
          )}

          {currentAccount && !loading && (
            <>
              <section
                className="customer-metrics"
                aria-label="Credit account overview"
              >
                <article className="customer-metric">
                  <p>Credit limit</p>

                  <strong>
                    {formatUSDC(
                      currentAccount.creditLimitCents
                    )}
                  </strong>

                  <small>Demo credit limit</small>
                </article>

                <article className="customer-metric">
                  <p>Available credit</p>

                  <strong className="customer-positive">
                    {formatUSDC(
                      currentAccount.availableCreditCents
                    )}
                  </strong>

                  <small>Available for purchases</small>
                </article>

                <article className="customer-metric">
                  <p>Outstanding balance</p>

                  <strong className="customer-warning">
                    {formatUSDC(
                      currentAccount.outstandingBalanceCents
                    )}
                  </strong>

                  <small>Remaining repayments</small>
                </article>

                <article className="customer-metric">
                  <p>Next installment</p>

                  <strong className="customer-accent">
                    {formatUSDC(
                      nextInstallment?.amountCents ?? 0
                    )}
                  </strong>

                  <small>
                    {nextInstallment
                      ? `Due ${formatDate(
                          nextInstallment.dueDate
                        )}`
                      : "No pending installments"}
                  </small>
                </article>
              </section>

              <section className="customer-panel">
                <div className="customer-section-header">
                  <h2>Credit utilization</h2>

                  <strong className="customer-accent">
                    {utilization.toFixed(0)}%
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
                  {formatUSDC(
                    currentAccount.outstandingBalanceCents
                  )}{" "}
                  used of{" "}
                  {formatUSDC(
                    currentAccount.creditLimitCents
                  )}
                </p>
              </section>

              <section className="customer-panel">
                <h2>Purchase history</h2>

                {currentAccount.purchases.length === 0 ? (
                  <p className="customer-muted">
                    No purchases found.
                  </p>
                ) : (
                  <div className="customer-list">
                    {currentAccount.purchases.map(
                      (purchase) => (
                        <article
                          key={purchase.id}
                          className="customer-list-item"
                        >
                          <div>
                            <h3>{purchase.merchantName}</h3>

                            <p className="customer-muted">
                              Order: {purchase.orderId}
                            </p>

                            <p className="customer-muted">
                              {formatDate(
                                purchase.createdAt
                              )}
                            </p>
                          </div>

                          <div className="customer-list-right">
                            <strong>
                              {formatUSDC(
                                purchase.amountCents
                              )}
                            </strong>

                            <span
                              className={
                                purchase.status === "repaid"
                                  ? "customer-status customer-status-paid"
                                  : purchase.status === "cancelled"
                                    ? "customer-status"
                                    : "customer-status customer-status-pending"
                              }
                            >
                              {purchase.status === "repaid"
                                ? "Fully repaid"
                                : purchase.status === "cancelled"
                                  ? "Cancelled"
                                  : "Active"}
                            </span>
                          </div>
                        </article>
                      )
                    )}
                  </div>
                )}
              </section>

              <section className="customer-panel">
                <h2>Repayment schedule</h2>

                {currentAccount.purchases
                  .filter(
                    (purchase) =>
                      purchase.status !== "cancelled"
                  )
                  .map((purchase) => (
                    <div
                      key={purchase.id}
                      className="customer-list"
                    >
                      <p className="customer-muted">
                        Order {purchase.orderId}
                      </p>

                      {purchase.installments.map(
                        (installment) => (
                          <article
                            key={installment.id}
                            className="customer-list-item"
                          >
                            <div>
                              <h3>
                                Installment{" "}
                                {installment.installmentNumber}
                              </h3>

                              <p className="customer-muted">
                                Due:{" "}
                                {formatDate(
                                  installment.dueDate
                                )}
                              </p>
                            </div>

                            <div className="customer-list-right">
                              <strong>
                                {formatUSDC(
                                  installment.amountCents
                                )}
                              </strong>

                              <span
                                className={
                                  installment.status === "paid"
                                    ? "customer-status customer-status-paid"
                                    : "customer-status customer-status-pending"
                                }
                              >
                                {installment.status === "paid"
                                  ? "Paid"
                                  : installment.status === "overdue"
                                    ? "Overdue"
                                    : installment.id ===
                                        nextInstallment?.id &&
                                      purchase.id ===
                                        activePurchase?.id
                                      ? "Next payment"
                                      : "Pending"}
                              </span>
                            </div>
                          </article>
                        )
                      )}
                    </div>
                  ))}

                <div className="customer-actions">
                  <button
                    type="button"
                    className="customer-button customer-button-primary"
                    onClick={handleRepayment}
                    disabled={
                      processing || !nextInstallment
                    }
                  >
                    {processing
                      ? "Processing..."
                      : nextInstallment
                        ? `Make mock repayment - ${formatUSDC(
                            nextInstallment.amountCents
                          )}`
                        : "All installments repaid"}
                  </button>

                  <button
                    type="button"
                    className="customer-button customer-button-secondary"
                    onClick={handleReset}
                    disabled={processing}
                  >
                    Reset demonstration
                  </button>
                </div>

                <p className="customer-muted">
                  Mock repayments do not require a wallet
                  signature or transfer any tokens.
                  Demonstration data is temporary.
                </p>
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}
