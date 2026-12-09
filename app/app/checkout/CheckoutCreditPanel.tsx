"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { ConnectWalletButton } from "../../src/components/ConnectWalletButton";
import { getBackendHealth, getBackendMerchant, getBackendCustomerCredit, calculateAvailableCredit, formatRawAmount, getApiErrorMessage } from "../../src/lib/api/client";
import type { BackendCreditResponse } from "../../src/types/backend";
import type { CheckoutPaymentRequest } from "../../src/types/solana-pay";
import styles from "./checkout.module.css";

type CreditState = { kind: "idle" | "loading" } | { kind: "error"; message: string } | { kind: "ready"; credit: BackendCreditResponse; available: string; merchant: string };

export function CheckoutCreditPanel({ request }: { request: CheckoutPaymentRequest }) {
  const { connected, publicKey } = useWallet();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const wallet = mounted && connected && publicKey ? publicKey.toBase58() : null;
  return (
    <div className={styles.creditPanel}>
      <h3>Customer credit check</h3>
      {!mounted ? <p role="status">Loading wallet...</p> : !wallet ? <>
        <p className={styles.muted}>Connect your development wallet to check available credit.</p>
        <ConnectWalletButton />
      </> : <CreditCheck key={wallet} wallet={wallet} request={request} />}
    </div>
  );
}

function CreditCheck({ wallet, request }: { wallet: string; request: CheckoutPaymentRequest }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CreditState>({ kind: "idle" });
  useEffect(() => {
    if (!attempt) return;
    let active = true;
    async function check() {
      try {
        if (wallet === request.reference) throw new Error("Customer wallet must differ from the payment reference.");
        const health = await getBackendHealth();
        if (health?.status !== "ok") throw new Error("Backend health check failed.");
        if (!active) return;
        const merchant = await getBackendMerchant(request.merchantId);
        if (typeof merchant?.label !== "string" || !merchant.label.trim()) throw new Error("Invalid merchant response.");
        if (!active) return;
        const credit = await getBackendCustomerCredit(wallet);
        if (!credit || typeof credit.creditLimit !== "string" || typeof credit.usedCredit !== "string" || !/^\d+$/.test(credit.creditLimit) || !/^\d+$/.test(credit.usedCredit)) throw new Error("Invalid backend credit response.");
        const available = calculateAvailableCredit(credit);
        if (active) setState({ kind: "ready", credit, available, merchant: merchant.label });
      } catch (error) {
        if (active) setState({ kind: "error", message: getApiErrorMessage(error) });
      }
    }
    void check();
    return () => { active = false; };
  }, [attempt, wallet, request.merchantId, request.reference]);
  const sufficient = state.kind === "ready" && BigInt(state.available) >= BigInt(request.amount);
  return <>
    <p className={styles.muted}>Connected customer wallet</p>
    <code>{wallet}</code>
    <ConnectWalletButton />
    <button type="button" className={styles.secondaryButton} disabled={state.kind === "loading"} onClick={() => { setState({ kind: "loading" }); setAttempt(n => n + 1); }}>
      {state.kind === "loading" ? "Checking credit..." : attempt ? "Refresh credit" : "Check available credit"}
    </button>
    {state.kind === "idle" && <p className={styles.muted}>Credit has not been checked.</p>}
    {state.kind === "loading" && <p role="status">Reading backend credit information...</p>}
    {state.kind === "error" && <p className={styles.error} role="alert">{state.message}</p>}
    {state.kind === "ready" && <>
      <div className={styles.detailRow}><span>Backend merchant label</span><strong>{state.merchant}</strong></div>
      <div className={styles.detailRow}><span>Credit limit</span><strong>{formatRawAmount(state.credit.creditLimit)}</strong></div>
      <div className={styles.detailRow}><span>Used credit</span><strong>{formatRawAmount(state.credit.usedCredit)}</strong></div>
      <div className={styles.detailRow}><span>Available credit</span><strong>{formatRawAmount(state.available)}</strong></div>
      <div className={styles.detailRow}><span>Requested amount</span><strong>{formatRawAmount(String(request.amount))}</strong></div>
      {sufficient ? <>
        <p className={styles.creditSuccess} role="status">Sufficient available credit (advisory only).</p>
        <div className={styles.detailRow}><span>Estimated remaining credit</span><strong>{formatRawAmount((BigInt(state.available) - BigInt(request.amount)).toString())}</strong></div>
      </> : <p className={styles.warning} role="status">Insufficient available credit. Additional credit required: {formatRawAmount((BigInt(request.amount) - BigInt(state.available)).toString())}.</p>}
    </>}
    <p className={styles.muted}>Read-only snapshot. This check does not reserve credit, authenticate wallet ownership, verify the order or approve a payment.</p>
  </>;
}
