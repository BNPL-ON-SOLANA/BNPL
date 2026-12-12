import { Keypair, PublicKey } from "@solana/web3.js";

import type {
  MerchantAccount,
  MerchantOrder,
  MerchantRegistrationRequest,
  CreateMerchantOrderRequest,
  MerchantStatistics,
  MerchantResult,
} from "../../types/merchant";

const DEMO_MERCHANT_ID = "demo-merchant";

const MAX_AMOUNT_CENTS = 100_000;

const merchants = new Map<string, MerchantAccount>();

function cloneAccount(
  account: MerchantAccount
): MerchantAccount {
  return structuredClone(account);
}

function isValidWallet(address: string): boolean {
  try {
    new PublicKey(address);
    return true;
  } catch {
    return false;
  }
}

function failure(
  message: string,
  account: MerchantAccount | null = null
): MerchantResult {
  return {
    success: false,
    message,
    account: account ? cloneAccount(account) : null,
  };
}

export async function getMockMerchantAccount(
  walletAddress: string
): Promise<MerchantAccount | null> {
  const account = merchants.get(walletAddress);

  return account ? cloneAccount(account) : null;
}

export async function registerMockMerchant(
  request: MerchantRegistrationRequest
): Promise<MerchantResult> {
  const walletAddress = request.walletAddress.trim();
  const businessName = request.businessName.trim();

  if (!isValidWallet(walletAddress)) {
    return failure("A valid wallet address is required.");
  }

  if (
    businessName.length < 2 ||
    businessName.length > 80
  ) {
    return failure(
      "Business name must contain 2 to 80 characters."
    );
  }

  const existing = merchants.get(walletAddress);

  if (existing) {
    return failure(
      "This wallet already has a mock merchant account.",
      existing
    );
  }

  const account: MerchantAccount = {
    id: DEMO_MERCHANT_ID,
    walletAddress,
    businessName,
    registered: true,
    registeredAt: new Date().toISOString(),
    orders: [],
  };

  merchants.set(walletAddress, account);

  return {
    success: true,
    message: "Mock merchant registration successful.",
    account: cloneAccount(account),
  };
}

export async function createMockMerchantOrder(
  request: CreateMerchantOrderRequest
): Promise<MerchantResult> {
  const account = merchants.get(request.walletAddress);

  if (!account?.registered) {
    return failure("Register a merchant account first.");
  }

  const orderId = request.orderId.trim();
  const description = request.description.trim();

  if (!orderId || orderId.length > 50) {
    return failure(
      "Order ID must contain 1 to 50 characters.",
      account
    );
  }

  if (!description || description.length > 200) {
    return failure(
      "Description must contain 1 to 200 characters.",
      account
    );
  }

  if (
    !Number.isSafeInteger(request.amountCents) ||
    request.amountCents <= 0 ||
    request.amountCents > MAX_AMOUNT_CENTS
  ) {
    return failure(
      "Enter an amount between 0.01 and 1000.00 USDC.",
      account
    );
  }

  const duplicate = account.orders.some(
    (order) =>
      order.orderId.toLowerCase() === orderId.toLowerCase()
  );

  if (duplicate) {
    return failure(
      "This order ID already exists.",
      account
    );
  }

  const reference = Keypair.generate()
    .publicKey.toBase58();

  const order: MerchantOrder = {
    id: reference,
    orderId,
    merchantId: account.id,
    reference,
    description,
    amountCents: request.amountCents,
    currency: "USDC",
    status: "pending",
    createdAt: new Date().toISOString(),
  };

  account.orders.unshift(order);

  return {
    success: true,
    message: "Mock payment request created.",
    account: cloneAccount(account),
    order: structuredClone(order),
  };
}

export async function completeMockMerchantOrder(
  walletAddress: string,
  orderId: string
): Promise<MerchantResult> {
  const account = merchants.get(walletAddress);

  if (!account) {
    return failure("Merchant account not found.");
  }

  const order = account.orders.find(
    (item) => item.id === orderId
  );

  if (!order) {
    return failure("Order not found.", account);
  }

  if (order.status !== "pending") {
    return failure(
      "Only pending orders can be completed.",
      account
    );
  }

  order.status = "completed";
  order.completedAt = new Date().toISOString();

  return {
    success: true,
    message: "Payment simulated successfully. No funds moved.",
    account: cloneAccount(account),
    order: structuredClone(order),
  };
}

export async function cancelMockMerchantOrder(
  walletAddress: string,
  orderId: string
): Promise<MerchantResult> {
  const account = merchants.get(walletAddress);

  if (!account) {
    return failure("Merchant account not found.");
  }

  const order = account.orders.find(
    (item) => item.id === orderId
  );

  if (!order) {
    return failure("Order not found.", account);
  }

  if (order.status !== "pending") {
    return failure(
      "Only pending orders can be cancelled.",
      account
    );
  }

  order.status = "cancelled";

  return {
    success: true,
    message: "Mock order cancelled.",
    account: cloneAccount(account),
    order: structuredClone(order),
  };
}

export function getMerchantStatistics(
  account: MerchantAccount | null
): MerchantStatistics {
  const orders = account?.orders ?? [];

  const completed = orders.filter(
    (order) => order.status === "completed"
  );

  return {
    totalSalesCents: completed.reduce(
      (total, order) => total + order.amountCents,
      0
    ),
    totalOrders: orders.length,
    pendingOrders: orders.filter(
      (order) => order.status === "pending"
    ).length,
    completedOrders: completed.length,
    cancelledOrders: orders.filter(
      (order) => order.status === "cancelled"
    ).length,
  };
}

export async function resetMockMerchantAccount(
  walletAddress: string
): Promise<MerchantResult> {
  merchants.delete(walletAddress);

  return {
    success: true,
    message: "Merchant demonstration reset.",
    account: null,
  };
}

export function formatMerchantUSDC(
  amountCents: number
): string {
  return `${(amountCents / 100).toFixed(2)} USDC`;
}
