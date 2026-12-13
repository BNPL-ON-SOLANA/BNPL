"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { useWallet } from "@solana/wallet-adapter-react";
import { Keypair } from "@solana/web3.js";

import { SolanaPayQRCode } from "../../src/components/SolanaPayQRCode";
import { ConnectWalletButton } from "../../src/components/ConnectWalletButton";

import {
  getApiBaseUrl,
  getBackendHealth,
  getBackendMerchant,
  getApiErrorMessage,
  formatRawAmount,
} from "../../src/lib/api/client";

import type {
  BackendMerchantResponse,
} from "../../src/types/backend";

import styles from "./merchant.module.css";

const MERCHANT_ID = "demo-merchant";

interface PreparedOrder {
  orderId: string;
  description: string;
  amount: number;
  reference: string;
}

export default function BackendMerchantDashboard() {
  const { connected, publicKey } = useWallet();

  const walletAddress =
    connected && publicKey
      ? publicKey.toBase58()
      : "";

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <main className={`page-shell ${styles.dashboard}`}>
      <section className={styles.heading}>
        <span className={styles.demoBadge}>
          BACKEND MODE - DEVELOPMENT PROTOTYPE
        </span>

        <h1>Merchant dashboard</h1>

        <p>
          Connect to the BNPL backend and prepare
          Solana Pay transaction requests.
        </p>
      </section>

      <div className={styles.notice}>
        Development prototype. Amounts are raw integer
        units, not USDC. Only use wallet payment links
        with a team-approved real-mode devnet backend.
        Never sign or submit mock transactions.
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
            the development merchant tools.
          </p>

          <ConnectWalletButton />
        </section>
      ) : (
        <MerchantWorkspace
          key={walletAddress}
          walletAddress={walletAddress}
        />
      )}
    </main>
  );
}

function MerchantWorkspace({
  walletAddress,
}: {
  walletAddress: string;
}) {
  const [merchant, setMerchant] =
    useState<BackendMerchantResponse | null>(null);

  const [loading, setLoading] = useState(true);

  const [orderId, setOrderId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [preparedOrder, setPreparedOrder] =
    useState<PreparedOrder | null>(null);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setMerchant(null);
    setError("");

    async function loadMerchant() {
      try {
        const health = await getBackendHealth();

        if (health.status !== "ok") {
          throw new Error(
            "The backend is not reporting a healthy status."
          );
        }

        const result =
          await getBackendMerchant(MERCHANT_ID);

        if (
          typeof result.label !== "string" ||
          !result.label.trim()
        ) {
          throw new Error(
            "Invalid merchant metadata received."
          );
        }

        if (active) {
          setMerchant(result);
        }
      } catch (error) {
        if (active) {
          setError(getApiErrorMessage(error));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadMerchant();

    return () => {
      active = false;
    };
  }, [refreshVersion]);

  function handlePrepareOrder(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!merchant || preparedOrder) {
      return;
    }

    setError("");
    setMessage("");

    const normalizedOrderId = orderId.trim();
    const normalizedDescription = description.trim();
    const normalizedAmount = amount.trim();

    if (
      !normalizedOrderId ||
      normalizedOrderId.length > 50
    ) {
      setError(
        "Order ID must contain 1 to 50 characters."
      );
      return;
    }

    if (
      !normalizedDescription ||
      normalizedDescription.length > 200
    ) {
      setError(
        "Description must contain 1 to 200 characters."
      );
      return;
    }

    if (!/^\d+$/.test(normalizedAmount)) {
      setError(
        "Enter a positive whole number of raw units."
      );
      return;
    }

    const numericAmount = Number(normalizedAmount);

    if (
      !Number.isSafeInteger(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > 1_000_000_000
    ) {
      setError(
        "Amount must be between 1 and 1,000,000,000 raw units."
      );
      return;
    }

    const reference = Keypair.generate()
      .publicKey.toBase58();

    setPreparedOrder({
      orderId: normalizedOrderId,
      description: normalizedDescription,
      amount: numericAmount,
      reference,
    });


    setMessage(
      "Order prepared. The customer wallet must request and approve the transaction. Payment is not confirmed."
    );
  }

  async function copyReference() {
    if (!preparedOrder) {
      return;
    }

    try {
      await navigator.clipboard.writeText(
        preparedOrder.reference
      );

      setMessage("Payment reference copied.");
      setError("");
    } catch {
      setError("Unable to copy payment reference.");
    }
  }

  function resetOrder() {
    setPreparedOrder(null);
    setOrderId("");
    setDescription("");
    setAmount("");

    setError("");

    setMessage(
      "Local form cleared. Previously shared payment links and backend orders have not been cancelled."
    );
  }

  return (
    <>
      <section className={styles.panel}>
        <div className={styles.sectionHeader}>
          <h2>Backend connection</h2>

          <button
            type="button"
            className={styles.secondaryButton}
            disabled={loading}
            onClick={() =>
              setRefreshVersion((value) => value + 1)
            }
          >
            {loading ? "Connecting..." : "Refresh merchant"}
          </button>
        </div>

        <p>Backend API URL</p>

        <code className={styles.reference}>
          {getApiBaseUrl()}
        </code>

        <p>Connected merchant wallet</p>

        <p className={styles.walletAddress}>
          {walletAddress}
        </p>

        {loading ? (
          <p>Checking backend connection...</p>
        ) : merchant ? (
          <span className={styles.completed}>
            Backend connected
          </span>
        ) : (
          <span className={styles.cancelled}>
            Merchant unavailable
          </span>
        )}
      </section>

      {message && (
        <div className={styles.success} role="status">
          {message}
        </div>
      )}

      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}

      {merchant && (
        <>
          <section className={styles.panel}>
            <h2>Backend merchant information</h2>

            <h3>{merchant.label}</h3>

            <p>Merchant ID: {MERCHANT_ID}</p>

            <small>
              This is the backend's predefined demo
              merchant. Connecting a wallet does not
              prove merchant ownership or registration.
            </small>
          </section>

          <section className={styles.panel}>
            <h2>Prepare payment request</h2>

            <p>
              Create a local order and generate a
              unique payment reference.
            </p>

            <form
              className={styles.form}
              onSubmit={handlePrepareOrder}
            >
              <label htmlFor="backend-order-id">
                Order ID
              </label>

              <input
                id="backend-order-id"
                value={orderId}
                onChange={(event) =>
                  setOrderId(event.target.value)
                }
                placeholder="BACKEND-001"
                maxLength={50}
                required
                disabled={!!preparedOrder}
              />

              <label htmlFor="backend-description">
                Product description
              </label>

              <textarea
                id="backend-description"
                value={description}
                onChange={(event) =>
                  setDescription(event.target.value)
                }
                placeholder="Demo product"
                maxLength={200}
                rows={3}
                required
                disabled={!!preparedOrder}
              />

              <label htmlFor="backend-amount">
                Amount (raw units)
              </label>

              <input
                id="backend-amount"
                type="number"
                inputMode="numeric"
                min="1"
                max="1000000000"
                step="1"
                value={amount}
                onChange={(event) =>
                  setAmount(event.target.value)
                }
                placeholder="50"
                required
                disabled={!!preparedOrder}
              />

              <small>
                Raw integer units are not equivalent
                to USDC until settlement token decimals
                are agreed by the team.
              </small>

              <button
                type="submit"
                className={styles.primaryButton}
                disabled={!!preparedOrder}
              >
                Prepare payment request
              </button>
            </form>
          </section>

          {preparedOrder && (
            <>
              <section className={styles.panel}>
                <h2>Prepared order</h2>

                <div className={styles.requestBox}>
                  <span className={styles.pending}>
                    Awaiting customer payment
                  </span>

                  <h3>{preparedOrder.orderId}</h3>

                  <strong className={styles.requestAmount}>
                    {formatRawAmount(
                      String(preparedOrder.amount)
                    )}
                  </strong>

                  <p>{preparedOrder.description}</p>

                  <small>Unique payment reference</small>

                  <code className={styles.reference}>
                    {preparedOrder.reference}
                  </code>

                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={copyReference}
                  >
                    Copy payment reference
                  </button>

                  <SolanaPayQRCode
                    key={preparedOrder.reference}
                    request={{
                      merchantId: MERCHANT_ID,
                      orderId: preparedOrder.orderId,
                      description: preparedOrder.description,
                      amount: preparedOrder.amount,
                      reference: preparedOrder.reference,
                    }}
                  />
                </div>
              </section>

            </>
          )}

          {preparedOrder && (
            <section className={styles.panel}>
              <h2>Order controls</h2>

              <p>
                Clear the local form to prepare another
                order. This does not revoke a previously
                shared payment link or cancel a backend order.
              </p>

              <button
                type="button"
                className={styles.secondaryButton}
                onClick={resetOrder}
              >
                Clear local order
              </button>
            </section>
          )}

          <section className={styles.panel}>
            <h2>Merchant sales history</h2>

            <p>
              Backend merchant sales history and
              registration are not available yet.
              Use Local mock mode to demonstrate
              these features.
            </p>
          </section>
        </>
      )}
    </>
  );
}
