
"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { useWallet } from "@solana/wallet-adapter-react";

import { ConnectWalletButton } from "../../src/components/ConnectWalletButton";

import {
  getMockMerchantAccount,
  registerMockMerchant,
  createMockMerchantOrder,
  completeMockMerchantOrder,
  cancelMockMerchantOrder,
  resetMockMerchantAccount,
  getMerchantStatistics,
  formatMerchantUSDC,
} from "../../src/lib/mock/merchant";

import type {
  MerchantAccount,
  MerchantResult,
} from "../../src/types/merchant";

import styles from "./merchant.module.css";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default function MerchantPage() {
  const { connected, publicKey } = useWallet();

  const walletAddress =
    connected && publicKey
      ? publicKey.toBase58()
      : "";

  const [mounted, setMounted] = useState(false);

  const [account, setAccount] =
    useState<MerchantAccount | null>(null);

  const [businessName, setBusinessName] =
    useState("");

  const [orderId, setOrderId] = useState("");

  const [description, setDescription] =
    useState("");

  const [amount, setAmount] = useState("");

  const [loading, setLoading] = useState(false);

  const [processing, setProcessing] =
    useState(false);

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
    setBusinessName("");
    setOrderId("");
    setDescription("");
    setAmount("");
    setProcessing(false);

    if (!walletAddress) {
      setLoading(false);
      return;
    }

    setLoading(true);

    getMockMerchantAccount(walletAddress)
      .then((result) => {
        if (active) {
          setAccount(result);
        }
      })
      .catch(() => {
        if (active) {
          setError(
            "Unable to load merchant account."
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

  const statistics =
    getMerchantStatistics(currentAccount);

  const latestPendingOrder =
    currentAccount?.orders.find(
      (order) => order.status === "pending"
    );

  function applyResult(result: MerchantResult) {
    setAccount(result.account);

    if (result.success) {
      setMessage(result.message);
      setError("");
    } else {
      setError(result.message);
      setMessage("");
    }
  }

  async function handleRegistration(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!walletAddress || processing) {
      return;
    }

    setProcessing(true);
    setError("");
    setMessage("");

    try {
      const result = await registerMockMerchant({
        walletAddress,
        businessName,
      });

      applyResult(result);
    } catch {
      setError("Merchant registration failed.");
    } finally {
      setProcessing(false);
    }
  }

  async function handleCreateOrder(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !walletAddress ||
      !currentAccount ||
      processing
    ) {
      return;
    }

    setError("");
    setMessage("");

    const normalizedAmount = amount.trim();

    if (
      !/^\d+(\.\d{1,2})?$/.test(normalizedAmount)
    ) {
      setError(
        "Enter a valid amount with up to two decimal places."
      );
      return;
    }

    const numericAmount = Number(normalizedAmount);

    if (
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > 1000
    ) {
      setError(
        "Amount must be between 0.01 and 1000.00 USDC."
      );
      return;
    }

    const amountCents =
      Math.round(numericAmount * 100);

    setProcessing(true);

    try {
      const result = await createMockMerchantOrder({
        walletAddress,
        orderId,
        description,
        amountCents,
      });

      applyResult(result);

      if (result.success) {
        setOrderId("");
        setDescription("");
        setAmount("");
      }
    } catch {
      setError("Unable to create payment request.");
    } finally {
      setProcessing(false);
    }
  }

  async function handleComplete(id: string) {
    if (!walletAddress || processing) {
      return;
    }

    setProcessing(true);
    setError("");
    setMessage("");

    try {
      const result =
        await completeMockMerchantOrder(
          walletAddress,
          id
        );

      applyResult(result);
    } catch {
      setError("Unable to simulate payment.");
    } finally {
      setProcessing(false);
    }
  }

  async function handleCancel(id: string) {
    if (!walletAddress || processing) {
      return;
    }

    setProcessing(true);
    setError("");
    setMessage("");

    try {
      const result =
        await cancelMockMerchantOrder(
          walletAddress,
          id
        );

      applyResult(result);
    } catch {
      setError("Unable to cancel order.");
    } finally {
      setProcessing(false);
    }
  }

  async function handleReset() {
    if (!walletAddress || processing) {
      return;
    }

    const confirmed = window.confirm(
      "Reset merchant registration and all mock orders?"
    );

    if (!confirmed) {
      return;
    }

    setProcessing(true);

    try {
      const result =
        await resetMockMerchantAccount(
          walletAddress
        );

      applyResult(result);

      setBusinessName("");
      setOrderId("");
      setDescription("");
      setAmount("");
    } catch {
      setError("Unable to reset demonstration.");
    } finally {
      setProcessing(false);
    }
  }

  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference);

      setMessage("Payment reference copied.");
      setError("");
    } catch {
      setError("Unable to copy payment reference.");
    }
  }

  return (
    <main className={`page-shell ${styles.dashboard}`}>
      <section className={styles.heading}>
        <span className={styles.demoBadge}>
          MOCK MODE - DEVNET PROTOTYPE
        </span>

        <h1>Merchant dashboard</h1>

        <p>
          Manage your business, create payment
          requests and monitor BNPL orders.
        </p>
      </section>

      <div className={styles.notice}>
        Educational prototype. All merchant
        registrations and payments are simulated.
        No real funds or blockchain transactions.
      </div>

      {!mounted ? (
        <section className={styles.panel}>
          Loading merchant dashboard...
        </section>
      ) : !walletAddress ? (
        <section className={styles.panel}>
          <h2>Connect your wallet</h2>

          <p>
            Connect your Phantom wallet to access
            the merchant dashboard.
          </p>

          <ConnectWalletButton />
        </section>
      ) : loading ? (
        <section className={styles.panel}>
          Loading merchant account...
        </section>
      ) : (
        <>
          <section className={styles.panel}>
            <h2>Connected wallet</h2>

            <p className={styles.walletAddress}>
              {walletAddress}
            </p>
          </section>

          {message && (
            <div
              className={styles.success}
              role="status"
            >
              {message}
            </div>
          )}

          {error && (
            <div
              className={styles.error}
              role="alert"
            >
              {error}
            </div>
          )}

          <section
            className={styles.metrics}
            aria-label="Merchant statistics"
          >
            <article className={styles.metric}>
              <span>Total sales</span>

              <strong className={styles.positive}>
                {formatMerchantUSDC(
                  statistics.totalSalesCents
                )}
              </strong>

              <small>Simulated completed sales</small>
            </article>

            <article className={styles.metric}>
              <span>Total orders</span>

              <strong>
                {statistics.totalOrders}
              </strong>

              <small>All payment requests</small>
            </article>

            <article className={styles.metric}>
              <span>Pending payments</span>

              <strong className={styles.warning}>
                {statistics.pendingOrders}
              </strong>

              <small>Awaiting simulated payment</small>
            </article>

            <article className={styles.metric}>
              <span>Completed payments</span>

              <strong className={styles.accent}>
                {statistics.completedOrders}
              </strong>

              <small>
                {statistics.cancelledOrders} cancelled
              </small>
            </article>
          </section>

          {!currentAccount ? (
            <section className={styles.panel}>
              <h2>Merchant registration</h2>

              <p>
                Register a local demonstration
                merchant account.
              </p>

              <form
                className={styles.form}
                onSubmit={handleRegistration}
              >
                <label htmlFor="businessName">
                  Business name
                </label>

                <input
                  id="businessName"
                  type="text"
                  placeholder="Demo Merchant"
                  value={businessName}
                  onChange={(event) =>
                    setBusinessName(event.target.value)
                  }
                  minLength={2}
                  maxLength={80}
                  required
                  disabled={processing}
                />

                <button
                  type="submit"
                  className={styles.primaryButton}
                  disabled={processing}
                >
                  {processing
                    ? "Registering..."
                    : "Register mock merchant"}
                </button>
              </form>
            </section>
          ) : (
            <>
              <section className={styles.panel}>
                <div className={styles.sectionHeader}>
                  <h2>Merchant account</h2>

                  <span className={styles.completed}>
                    Mock registered
                  </span>
                </div>

                <h3>{currentAccount.businessName}</h3>

                <p>
                  Merchant ID: {currentAccount.id}
                </p>

                <p>
                  Registered:{" "}
                  {formatDate(
                    currentAccount.registeredAt
                  )}{" "}
                  UTC
                </p>
              </section>

              <section className={styles.panel}>
                <h2>Create payment request</h2>

                <p>
                  Enter the order details to generate
                  a unique mock payment reference.
                </p>

                <form
                  className={styles.form}
                  onSubmit={handleCreateOrder}
                >
                  <label htmlFor="orderId">
                    Order ID
                  </label>

                  <input
                    id="orderId"
                    type="text"
                    placeholder="BNPL-002"
                    value={orderId}
                    onChange={(event) =>
                      setOrderId(event.target.value)
                    }
                    maxLength={50}
                    required
                    disabled={processing}
                  />

                  <label htmlFor="description">
                    Product description
                  </label>

                  <textarea
                    id="description"
                    placeholder="Demo product"
                    value={description}
                    onChange={(event) =>
                      setDescription(event.target.value)
                    }
                    maxLength={200}
                    rows={3}
                    required
                    disabled={processing}
                  />

                  <label htmlFor="amount">
                    Amount (USDC)
                  </label>

                  <input
                    id="amount"
                    type="number"
                    inputMode="decimal"
                    placeholder="100.00"
                    min="0.01"
                    max="1000"
                    step="0.01"
                    value={amount}
                    onChange={(event) =>
                      setAmount(event.target.value)
                    }
                    required
                    disabled={processing}
                  />

                  <small>
                    Temporary demo limit: 1,000 USDC.
                  </small>

                  <button
                    type="submit"
                    className={styles.primaryButton}
                    disabled={processing}
                  >
                    {processing
                      ? "Processing..."
                      : "Generate mock payment request"}
                  </button>
                </form>
              </section>

              <section className={styles.panel}>
                <h2>Payment request</h2>

                {latestPendingOrder ? (
                  <div className={styles.requestBox}>
                    <span className={styles.pending}>
                      Awaiting mock payment
                    </span>

                    <h3>
                      {latestPendingOrder.orderId}
                    </h3>

                    <strong className={styles.requestAmount}>
                      {formatMerchantUSDC(
                        latestPendingOrder.amountCents
                      )}
                    </strong>

                    <p>
                      {latestPendingOrder.description}
                    </p>

                    <small>Payment reference</small>

                    <code className={styles.reference}>
                      {latestPendingOrder.reference}
                    </code>

                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() =>
                        copyReference(
                          latestPendingOrder.reference
                        )
                      }
                    >
                      Copy payment reference
                    </button>

                    <div className={styles.qrPlaceholder}>
                      <span aria-hidden="true">▦</span>

                      <strong>
                        Solana Pay QR code
                      </strong>

                      <small>
                        QR generation will be added
                        during backend integration.
                      </small>
                    </div>
                  </div>
                ) : (
                  <p className={styles.empty}>
                    No pending payment requests.
                  </p>
                )}
              </section>

              <section className={styles.panel}>
                <h2>Transaction history</h2>

                {currentAccount.orders.length === 0 ? (
                  <p className={styles.empty}>
                    No orders yet. Create your first
                    payment request.
                  </p>
                ) : (
                  <div className={styles.orderList}>
                    {currentAccount.orders.map(
                      (order) => (
                        <article
                          key={order.id}
                          className={styles.order}
                        >
                          <div className={styles.sectionHeader}>
                            <h3>{order.orderId}</h3>

                            <span
                              className={
                                order.status === "completed"
                                  ? styles.completed
                                  : order.status === "cancelled"
                                  ? styles.cancelled
                                  : styles.pending
                              }
                            >
                              {order.status}
                            </span>
                          </div>

                          <strong className={styles.orderAmount}>
                            {formatMerchantUSDC(
                              order.amountCents
                            )}
                          </strong>

                          <p>{order.description}</p>

                          <small>
                            Created:{" "}
                            {formatDate(order.createdAt)}
                            {" "}UTC
                          </small>

                          {order.completedAt && (
                            <small>
                              Completed:{" "}
                              {formatDate(order.completedAt)}
                              {" "}UTC
                            </small>
                          )}

                          <small>Payment reference</small>

                          <code className={styles.reference}>
                            {order.reference}
                          </code>

                          {order.status === "pending" && (
                            <div className={styles.actions}>
                              <button
                                type="button"
                                className={styles.primaryButton}
                                disabled={processing}
                                onClick={() =>
                                  handleComplete(order.id)
                                }
                              >
                                Simulate payment
                              </button>

                              <button
                                type="button"
                                className={styles.dangerButton}
                                disabled={processing}
                                onClick={() =>
                                  handleCancel(order.id)
                                }
                              >
                                Cancel order
                              </button>
                            </div>
                          )}
                        </article>
                      )
                    )}
                  </div>
                )}
              </section>

              <section className={styles.panel}>
                <h2>Demonstration controls</h2>

                <p>
                  Reset the local merchant account
                  and all simulated orders.
                </p>

                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={processing}
                  onClick={handleReset}
                >
                  Reset demonstration
                </button>
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}
