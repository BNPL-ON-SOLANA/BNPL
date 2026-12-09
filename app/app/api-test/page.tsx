
"use client";

/**
 * BNPL on Solana Pay
 * Backend API connectivity diagnostics
 *
 * Frontend developer: George Tsolos
 *
 * Read-only diagnostics for local development.
 */

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";

import {
  getApiBaseUrl,
  getBackendHealth,
  getBackendMerchant,
  getBackendCustomerCredit,
  getBackendCustomerPurchases,
  calculateAvailableCredit,
  calculateCreditUtilization,
  formatRawAmount,
  getApiErrorMessage,
} from "../../src/lib/api/client";

import styles from "./api-test.module.css";

type TestStatus = "pending" | "running" | "passed" | "failed";

interface TestResult {
  name: string;
  status: TestStatus;
  details: string;
}

const initialResults: TestResult[] = [
  {
    name: "Backend health",
    status: "pending",
    details: "Not tested yet.",
  },
  {
    name: "Merchant information",
    status: "pending",
    details: "Not tested yet.",
  },
  {
    name: "Customer credit",
    status: "pending",
    details: "Not tested yet.",
  },
  {
    name: "Customer purchase history",
    status: "pending",
    details: "Not tested yet.",
  },
];

export default function ApiTestPage() {
  const { publicKey, connected } = useWallet();

  const [manualWallet, setManualWallet] = useState("");
  const [results, setResults] =
    useState<TestResult[]>(initialResults);

  const [running, setRunning] = useState(false);

  const walletAddress =
    manualWallet.trim() ||
    (connected && publicKey
      ? publicKey.toBase58()
      : "");

  const passedCount = results.filter(
    (result) => result.status === "passed",
  ).length;

  const failedCount = results.filter(
    (result) => result.status === "failed",
  ).length;

  function updateResult(
    index: number,
    status: TestStatus,
    details: string,
  ) {
    setResults((previous) =>
      previous.map((result, currentIndex) =>
        currentIndex === index
          ? { ...result, status, details }
          : result,
      ),
    );
  }

  async function runTest(
    index: number,
    action: () => Promise<string>,
  ) {
    updateResult(index, "running", "Testing...");

    try {
      const details = await action();

      updateResult(index, "passed", details);
    } catch (error) {
      updateResult(
        index,
        "failed",
        getApiErrorMessage(error),
      );
    }
  }

  function requireWallet(): string {
    if (!walletAddress) {
      throw new Error(
        "Connect your wallet or enter a test public address.",
      );
    }

    try {
      return new PublicKey(walletAddress).toBase58();
    } catch {
      throw new Error(
        "Enter a valid Solana public address.",
      );
    }
  }

  async function runAllTests() {
    if (running) return;

    setRunning(true);

    setResults(
      initialResults.map((result) => ({ ...result })),
    );

    try {
      await runTest(0, async () => {
        const response = await getBackendHealth();

        if (response.status !== "ok") {
          throw new Error(
            "Unexpected backend health response.",
          );
        }

        return JSON.stringify(response, null, 2);
      });

      await runTest(1, async () => {
        const merchant =
          await getBackendMerchant("demo-merchant");

        if (
          typeof merchant.label !== "string" ||
          typeof merchant.icon !== "string"
        ) {
          throw new Error(
            "Invalid merchant response.",
          );
        }

        return JSON.stringify(merchant, null, 2);
      });

      await runTest(2, async () => {
        const wallet = requireWallet();

        const credit =
          await getBackendCustomerCredit(wallet);

        const available =
          calculateAvailableCredit(credit);

        return JSON.stringify(
          {
            wallet,
            creditLimit: formatRawAmount(
              credit.creditLimit,
            ),
            usedCredit: formatRawAmount(
              credit.usedCredit,
            ),
            availableCredit:
              formatRawAmount(available),
            utilization:
              `${calculateCreditUtilization(credit)}%`,
          },
          null,
          2,
        );
      });

      await runTest(3, async () => {
        const wallet = requireWallet();

        const history =
          await getBackendCustomerPurchases(wallet);

        if (!Array.isArray(history.purchases)) {
          throw new Error(
            "Invalid purchase history response.",
          );
        }

        return JSON.stringify(history, null, 2);
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className={`page-shell ${styles.dashboard}`}>
      <section className={styles.heading}>
        <span className={styles.badge}>
          DEVELOPMENT DIAGNOSTICS
        </span>

        <h1>Backend API connectivity</h1>

        <p>
          Verify communication between the Next.js
          frontend and the BNPL backend.
        </p>
      </section>

      <section className={styles.notice}>
        Read-only local development tests. No wallet
        signatures, payment confirmations or blockchain
        transactions are performed.
      </section>

      <section className={styles.panel}>
        <h2>Connection configuration</h2>

        <div className={styles.field}>
          <label>Backend API URL</label>

          <code>{getApiBaseUrl()}</code>
        </div>

        <div className={styles.field}>
          <label htmlFor="test-wallet">
            Test customer public address
          </label>

          <input
            id="test-wallet"
            type="text"
            value={manualWallet}
            onChange={(event) =>
              setManualWallet(event.target.value)
            }
            placeholder="Enter a Solana public address"
            disabled={running}
            autoComplete="off"
            spellCheck={false}
          />

          <small>
            Leave empty to use your connected wallet.
            Never enter a private key or recovery phrase.
          </small>
        </div>

        <div className={styles.field}>
          <label>Selected customer</label>

          <code>
            {walletAddress || "No wallet selected"}
          </code>
        </div>

        <button
          type="button"
          className={styles.button}
          onClick={runAllTests}
          disabled={running}
        >
          {running
            ? "Running API tests..."
            : "Run all API tests"}
        </button>
      </section>

      <section
        className={styles.summary}
        aria-live="polite"
      >
        <div className={styles.metric}>
          <span>Total tests</span>
          <strong>{results.length}</strong>
        </div>

        <div className={styles.metric}>
          <span>Passed</span>
          <strong className={styles.passed}>
            {passedCount}
          </strong>
        </div>

        <div className={styles.metric}>
          <span>Failed</span>
          <strong className={styles.failed}>
            {failedCount}
          </strong>
        </div>
      </section>

      <section className={styles.results}>
        {results.map((result) => (
          <article
            key={result.name}
            className={styles.panel}
          >
            <div className={styles.resultHeader}>
              <h2>{result.name}</h2>

              <span
                className={`${styles.status} ${
                  styles[result.status]
                }`}
              >
                {result.status.toUpperCase()}
              </span>
            </div>

            <pre className={styles.output}>
              {result.details}
            </pre>
          </article>
        ))}
      </section>

      <p className={styles.footer}>
        BNPL on Solana Pay — Frontend API diagnostics
      </p>
    </main>
  );
}
