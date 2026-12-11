"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { parseCheckoutPaymentRequest } from "../../src/lib/solana-pay/payment-request";
import { CheckoutCreditPanel } from "./CheckoutCreditPanel";
import styles from "./checkout.module.css";

function CheckoutContent() {
  const searchParams = useSearchParams();
  const result = parseCheckoutPaymentRequest(new URLSearchParams(searchParams.toString()));

  if (!result.valid) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <span className={styles.badge}>DEVELOPMENT PREVIEW</span>
          <h1>Invalid checkout request</h1>
          <p className={styles.error} role="alert">{result.error}</p>
          <p className={styles.muted}>Please ask the merchant to generate a new checkout link.</p>
          <Link href="/merchant" className={styles.primaryButton}>Return to merchant dashboard</Link>
          <Link href="/" className={styles.secondaryButton}>Return home</Link>
        </section>
      </main>
    );
  }

  const request = result.request;
  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <span className={styles.badge}>DEVNET DEVELOPMENT PREVIEW</span>
        <h1>Review your purchase</h1>
        <p>Review the checkout details before proceeding with a future BNPL payment.</p>
      </section>
      <div className={styles.grid}>
        <section className={styles.card}>
          <h2>Order summary</h2>
          <div className={styles.detailRow}><span>Merchant ID</span><strong>{request.merchantId}</strong></div>
          <div className={styles.detailRow}><span>Order ID</span><strong>{request.orderId}</strong></div>
          <div className={styles.detailRow}><span>Description</span><strong>{request.description}</strong></div>
          <div className={styles.amountBox}>
            <span>Requested purchase amount</span>
            <strong className={styles.amount}>{request.amount.toLocaleString("en-US")}</strong>
            <small>Raw backend units</small>
          </div>
          <div className={styles.referenceBox}><span>Payment reference</span><code>{request.reference}</code></div>
        </section>
        <section className={styles.card}>
          <h2>BNPL payment terms</h2>
          <CheckoutCreditPanel key={JSON.stringify(request)} request={request} />
          <div className={styles.detailRow}><span>Repayment schedule</span><strong>Not available</strong></div>
          <div className={styles.detailRow}><span>Due dates</span><strong>Not available</strong></div>
          <div className={styles.detailRow}><span>Fees</span><strong>Not confirmed</strong></div>
          <div className={styles.detailRow}><span>Total amount owed</span><strong>Not confirmed</strong></div>
          <div className={styles.warning}>Payment authorization is disabled until the backend verifies the order, available credit, settlement currency and repayment terms.</div>
          <button type="button" disabled className={styles.disabledButton}>Authorize BNPL payment - unavailable</button>
          <Link href="/customer" className={styles.primaryButton}>Open customer dashboard</Link>
          <Link href="/merchant" className={styles.secondaryButton}>Return to merchant dashboard</Link>
        </section>
      </div>
      <section className={styles.notice}>
        <h3>Development and security notice</h3>
        <p>This page displays unverified information supplied through the checkout URL. These details do not prove that an order exists or that the merchant has authorized it.</p>
        <p>Credit checks are advisory and read-only. No blockchain transaction is created, signed or submitted. No funds are transferred and no repayment obligation is established.</p>
        <p>The settlement mint, decimal conversion, fees and repayment terms must be confirmed before enabling payment authorization.</p>
      </section>
    </main>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<main className={styles.page}><section className={styles.card}><p role="status">Loading checkout details...</p></section></main>}>
      <CheckoutContent />
    </Suspense>
  );
}
