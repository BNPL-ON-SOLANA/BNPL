
/**
 * BNPL on Solana Pay
 * Mock customer service
 *
 * Frontend developer: George Tsolos
 *
 * Educational prototype.
 * No real funds or blockchain transactions.
 */

import type {
  CustomerCreditAccount,
  CustomerPurchase,
  RepaymentInstallment,
  RepaymentRequest,
  RepaymentResult,
} from "../../types/customer";

const CREDIT_LIMIT_CENTS = 50000;
const PURCHASE_AMOUNT_CENTS = 10000;
const INSTALLMENT_AMOUNT_CENTS = 2500;
const INSTALLMENT_COUNT = 4;

// Temporary in-memory storage, separated by wallet.
const accounts = new Map<string, CustomerCreditAccount>();

/**
 * Create a future installment due date.
 */
function getDueDate(daysFromNow: number): string {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + daysFromNow);

  return date.toISOString();
}

/**
 * Create the demonstration repayment schedule.
 */
function createInstallments(): RepaymentInstallment[] {
  return Array.from(
    { length: INSTALLMENT_COUNT },
    (_, index) => ({
      id: `installment-${index + 1}`,
      installmentNumber: index + 1,
      amountCents: INSTALLMENT_AMOUNT_CENTS,
      dueDate: getDueDate((index + 1) * 7),
      status: "pending",
    })
  );
}

/**
 * Create a demonstration purchase.
 */
function createMockPurchase(): CustomerPurchase {
  return {
    id: "purchase-001",
    orderId: "BNPL-001",
    merchantName: "Demo Merchant",
    amountCents: PURCHASE_AMOUNT_CENTS,
    outstandingCents: PURCHASE_AMOUNT_CENTS,
    createdAt: new Date().toISOString(),
    status: "active",
    installments: createInstallments(),
  };
}

/**
 * Create a new demonstration credit account.
 */
function createMockAccount(
  walletAddress: string
): CustomerCreditAccount {
  return {
    walletAddress,
    creditLimitCents: CREDIT_LIMIT_CENTS,
    availableCreditCents:
      CREDIT_LIMIT_CENTS - PURCHASE_AMOUNT_CENTS,
    outstandingBalanceCents: PURCHASE_AMOUNT_CENTS,
    currency: "USDC",
    purchases: [createMockPurchase()],
  };
}

/**
 * Return a copy so UI code cannot accidentally
 * mutate the stored mock account.
 */
function cloneAccount(
  account: CustomerCreditAccount
): CustomerCreditAccount {
  return structuredClone(account);
}

/**
 * Get or create a wallet-specific mock account.
 */
function getOrCreateAccount(
  walletAddress: string
): CustomerCreditAccount {
  if (!walletAddress.trim()) {
    throw new Error("A wallet address is required.");
  }

  let account = accounts.get(walletAddress);

  if (!account) {
    account = createMockAccount(walletAddress);
    accounts.set(walletAddress, account);
  }

  return account;
}

/**
 * Retrieve customer credit information.
 */
export async function getMockCustomerAccount(
  walletAddress: string
): Promise<CustomerCreditAccount> {
  const account = getOrCreateAccount(walletAddress);

  return cloneAccount(account);
}

/**
 * Recalculate purchase and account balances.
 */
function recalculateBalances(
  account: CustomerCreditAccount
): void {
  for (const purchase of account.purchases) {
    if (purchase.status === "cancelled") {
      purchase.outstandingCents = 0;
      continue;
    }

    purchase.outstandingCents = purchase.installments
      .filter((installment) => installment.status !== "paid")
      .reduce(
        (total, installment) =>
          total + installment.amountCents,
        0
      );

    purchase.status =
      purchase.outstandingCents === 0
        ? "repaid"
        : "active";
  }

  account.outstandingBalanceCents = account.purchases
    .filter((purchase) => purchase.status !== "cancelled")
    .reduce(
      (total, purchase) =>
        total + purchase.outstandingCents,
      0
    );

  account.availableCreditCents =
    account.creditLimitCents -
    account.outstandingBalanceCents;
}

/**
 * Simulate an installment repayment.
 *
 * This does not sign or submit a Solana transaction.
 */
export async function makeMockRepayment(
  request: RepaymentRequest
): Promise<RepaymentResult> {
  const account = getOrCreateAccount(
    request.walletAddress
  );

  const failure = (message: string): RepaymentResult => ({
    success: false,
    message,
    account: cloneAccount(account),
  });

  const purchase = account.purchases.find(
    (item) => item.id === request.purchaseId
  );

  if (!purchase) {
    return failure("Purchase not found.");
  }

  if (purchase.status === "cancelled") {
    return failure("This purchase has been cancelled.");
  }

  const installment = purchase.installments.find(
    (item) => item.id === request.installmentId
  );

  if (!installment) {
    return failure("Installment not found.");
  }

  if (installment.status === "paid") {
    return failure("This installment is already paid.");
  }

  const nextInstallment = purchase.installments.find(
    (item) => item.status !== "paid"
  );

  if (nextInstallment?.id !== installment.id) {
    return failure("Please repay installments in order.");
  }

  installment.status = "paid";
  installment.paidAt = new Date().toISOString();

  recalculateBalances(account);

  accounts.set(request.walletAddress, account);

  return {
    success: true,
    message:
      purchase.status === "repaid"
        ? "Mock repayment successful. Purchase fully repaid."
        : "Mock repayment successful.",
    account: cloneAccount(account),
  };
}

/**
 * Reset a wallet's demonstration account.
 */
export async function resetMockCustomerAccount(
  walletAddress: string
): Promise<CustomerCreditAccount> {
  if (!walletAddress.trim()) {
    throw new Error("A wallet address is required.");
  }

  const account = createMockAccount(walletAddress);

  accounts.set(walletAddress, account);

  return cloneAccount(account);
}

/**
 * Format integer cents for display.
 */
export function formatUSDC(amountCents: number): string {
  return `${(amountCents / 100).toFixed(2)} USDC`;
}
