
"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

import type {
  CheckoutPaymentRequest,
} from "../types/solana-pay";

import {
  createCheckoutPaymentLink,
  createSolanaPayTransactionRequestLink,
} from "../lib/solana-pay/payment-request";

import { getApiBaseUrl } from "../lib/api/client";

import styles from "./SolanaPayQRCode.module.css";

interface SolanaPayQRCodeProps {
  request: CheckoutPaymentRequest;
  onReady?: (reference: string) => void;
}

export function SolanaPayQRCode({
  request,
  onReady,
}: SolanaPayQRCodeProps) {
  const {
    merchantId,
    orderId,
    description,
    amount,
    reference,
  } = request;

  const [paymentUrl, setPaymentUrl] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [qrImage, setQrImage] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;

    async function generateQRCode() {
      setLoading(true);
      setError("");
      setMessage("");
      setQrImage("");
      setPaymentUrl("");
      setPreviewUrl("");

      try {
        const checkoutRequest = {
          merchantId,
          orderId,
          description,
          amount,
          reference,
        };

        const previewLink = createCheckoutPaymentLink(
          checkoutRequest,
          window.location.origin
        );

        if (!active) {
          return;
        }

        setPreviewUrl(previewLink.url);

        const paymentLink =
          createSolanaPayTransactionRequestLink(
            checkoutRequest,
            getApiBaseUrl()
          );

        const image = await QRCode.toDataURL(
          paymentLink.url,
          {
            width: 320,
            margin: 4,
            errorCorrectionLevel: "M",
            color: {
              dark: "#000000",
              light: "#FFFFFF",
            },
          }
        );

        if (!active) {
          return;
        }

        setPaymentUrl(paymentLink.url);
        setQrImage(image);
        onReady?.(reference);
      } catch (err) {
        if (!active) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "Unable to generate Solana Pay QR code."
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void generateQRCode();

    return () => {
      active = false;
    };
  }, [
    merchantId,
    orderId,
    description,
    amount,
    reference,
    onReady,
  ]);

  async function copyPaymentLink() {
    if (!paymentUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(paymentUrl);

      setMessage("Solana Pay link copied.");
    } catch {
      setMessage(
        "Unable to copy automatically. Select the URL manually."
      );
    }
  }

  return (
    <section
      className={styles.container}
      aria-label="Solana Pay transaction request QR code"
    >
      <div className={styles.heading}>
        <h3>Solana Pay QR code</h3>

        <span className={styles.badge}>
          TRANSACTION REQUEST
        </span>
      </div>

      <p className={styles.description}>
        Scan this QR code using a compatible Solana Pay
        wallet to request and review the BNPL transaction.
        The customer must approve the transaction in
        their wallet.
      </p>

      <div className={styles.details}>
        <strong>Order: {orderId}</strong>

        <span>
          Amount: {amount.toLocaleString("en-US")} raw units
        </span>
      </div>

      {loading && (
        <p role="status">Generating Solana Pay QR code...</p>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {!loading && !error && qrImage && paymentUrl && (
        <>
          <div className={styles.imageWrapper}>
            <img
              src={qrImage}
              width={320}
              height={320}
              alt={`Solana Pay transaction request QR code for order ${orderId}`}
              className={styles.qrImage}
            />
          </div>

          <label className={styles.label}>
            Solana Pay URL

            <input
              className={styles.urlInput}
              value={paymentUrl}
              readOnly
              onFocus={(event) =>
                event.currentTarget.select()
              }
            />
          </label>

          <div className={styles.actions}>
            <a
              href={paymentUrl}
              className={styles.primaryButton}
            >
              Open in wallet
            </a>

            <button
              type="button"
              onClick={copyPaymentLink}
              className={styles.secondaryButton}
            >
              Copy payment link
            </button>

            <a
              href={qrImage}
              download={`bnpl-solana-pay-${reference.slice(0, 12)}.png`}
              className={styles.secondaryButton}
            >
              Download QR
            </a>
          </div>

          {message && (
            <p className={styles.message} role="status">
              {message}
            </p>
          )}

          <p className={styles.notice}>
            Generating or scanning this QR code does not
            confirm a payment. Transaction execution
            and confirmation depend on the wallet,
            backend configuration and Solana network.
          </p>
        </>
      )}

      {previewUrl && (
        <>
          <div className={styles.actions}>
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryButton}
            >
              Open browser preview
            </a>
          </div>

          <p className={styles.notice}>
            The browser preview is for reviewing checkout
            details only. It does not initiate a wallet
            transaction.
          </p>
        </>
      )}
    </section>
  );
}
