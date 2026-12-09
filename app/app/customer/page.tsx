
"use client";

/**
 * BNPL on Solana Pay
 * Customer dashboard mode selector
 * Frontend developer: George Tsolos
 */

import { useState } from "react";

import MockCustomerDashboard
  from "./MockCustomerDashboard";

import BackendCustomerDashboard
  from "./BackendCustomerDashboard";

import styles from "./customer-mode.module.css";

type CustomerMode = "backend" | "mock";

export default function CustomerPage() {
  const [mode, setMode] =
    useState<CustomerMode>("backend");

  return (
    <>
      <div className={`page-shell ${styles.container}`}>
        <section className={styles.panel}>
          <div className={styles.heading}>
            <h2>Customer dashboard mode</h2>

            <p>
              Choose the backend-connected dashboard
              or the local repayment demonstration.
            </p>
          </div>

          <div
            className={styles.controls}
            role="group"
            aria-label="Customer dashboard mode"
          >
            <button
              type="button"
              aria-pressed={mode === "backend"}
              className={`${styles.button} ${
                mode === "backend"
                  ? styles.active
                  : ""
              }`}
              onClick={() => setMode("backend")}
            >
              Backend mode
            </button>

            <button
              type="button"
              aria-pressed={mode === "mock"}
              className={`${styles.button} ${
                mode === "mock"
                  ? styles.active
                  : ""
              }`}
              onClick={() => setMode("mock")}
            >
              Local mock mode
            </button>
          </div>

          <p className={styles.description}>
            {mode === "backend"
              ? "Backend-connected account and purchase data. Read-only development mode."
              : "Independent simulated account with installment repayments. No backend changes."}
          </p>
        </section>
      </div>

      {mode === "backend" ? (
        <BackendCustomerDashboard />
      ) : (
        <MockCustomerDashboard />
      )}
    </>
  );
}
