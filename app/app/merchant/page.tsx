
"use client";

import { useState } from "react";

import BackendMerchantDashboard from "./BackendMerchantDashboard";
import MockMerchantDashboard from "./MockMerchantDashboard";

import styles from "./merchant-mode.module.css";

type MerchantMode = "backend" | "mock";

export default function MerchantPage() {
  const [mode, setMode] =
    useState<MerchantMode>("backend");

  return (
    <>
      <section className="page-shell">
        <div className={styles.modePanel}>
          <h2>Merchant dashboard mode</h2>

          <p>
            Choose the backend-connected dashboard
            or the local merchant demonstration.
          </p>

          <div
            className={styles.modeButtons}
            role="group"
            aria-label="Merchant dashboard mode"
          >
            <button
              type="button"
              aria-pressed={mode === "backend"}
              className={
                mode === "backend"
                  ? styles.activeButton
                  : styles.modeButton
              }
              onClick={() => setMode("backend")}
            >
              Backend mode
            </button>

            <button
              type="button"
              aria-pressed={mode === "mock"}
              className={
                mode === "mock"
                  ? styles.activeButton
                  : styles.modeButton
              }
              onClick={() => setMode("mock")}
            >
              Local mock mode
            </button>
          </div>

          <small>
            {mode === "backend"
              ? "Connected to the development backend. Raw units and unsigned mock payment requests."
              : "Independent simulated merchant registration, orders and sales. No backend changes."}
          </small>
        </div>
      </section>

      <div hidden={mode !== "backend"}>
        <BackendMerchantDashboard />
      </div>

      <div hidden={mode !== "mock"}>
        <MockMerchantDashboard />
      </div>
    </>
  );
}
