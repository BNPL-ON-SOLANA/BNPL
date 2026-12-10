
"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

import type {
  CheckoutPaymentRequest,
} from "../types/solana-pay";

import {
  createCheckoutPaymentLink,
} from "../lib/solana-pay/payment-request";

import styles from "./SolanaPayQRCode.module.css";

interface SolanaPayQRCodeProps {
  request: CheckoutPaymentRequest;
}

export function SolanaPayQRCode({
  request,
}: SolanaPayQRCodeProps) {
  const {
    merchantId,
    orderId,
    description,
    amount,
    reference,
  } = request;

  const [paymentUrl, setPaymentUrl] = useState("");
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

      try {
        const paymentLink = createCheckoutPaymentLink(
          {
            merchantId,
            orderId,
            description,
            amount,
            reference,
          },
          window.location.origin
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
      } catch (err) {
        if (!active) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "Unable to generate checkout QR code."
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
  ]);

  async function copyPaymentLink() {
    try {
      await navigator.clipboard.writeText(paymentUrl);
      setMessage("Checkout link copied.");
    } catch {
      setMessage(
        "Unable to copy automatically. Select the URL manually."
      );
    }
  }

  return (
    <section
      className={styles.container}
      aria-label="Development checkout QR code"
    >
      <div className={styles.heading}>
        <h3>Checkout QR code</h3>

        <span className={styles.badge}>
          DEVELOPMENT PREVIEW
        </span>
      </div>

      <p className={styles.description}>
        Open this checkout link to review the purchase
        details. No real payment will be initiated.
      </p>

      {loading && (
        <p role="status">Generating QR code...</p>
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
              alt={`Development checkout QR code for order ${orderId}`}
              className={styles.qrImage}
            />
          </div>

          <div className={styles.details}>
            <strong>Order: {orderId}</strong>

            <span>
              Amount: {amount.toLocaleString("en-US")} raw units
            </span>
          </div>

          <label className={styles.label}>
            Checkout URL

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
              target="_blank"
              rel="noopener noreferrer"
              className={styles.primaryButton}
            >
              Open checkout
            </a>

            <button
              type="button"
              onClick={copyPaymentLink}
              className={styles.secondaryButton}
            >
              Copy link
            </button>

            <a
              href={qrImage}
              download={`bnpl-checkout-${reference.slice(0, 12)}.png`}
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
            Local development only. A localhost link
            cannot be opened directly from a separate
            mobile device. This QR code does not request
            a wallet signature or transfer funds.
          </p>
        </>
      )}
    </section>
  );
}
