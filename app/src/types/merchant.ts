export type MerchantOrderStatus =
  | "pending"
  | "completed"
  | "cancelled";

export interface MerchantOrder {
  id: string;
  orderId: string;
  merchantId: string;
  reference: string;
  description: string;
  amountCents: number;
  currency: "USDC";
  status: MerchantOrderStatus;
  createdAt: string;
  completedAt?: string;
}

export interface MerchantAccount {
  id: string;
  walletAddress: string;
  businessName: string;
  registered: boolean;
  registeredAt: string;
  orders: MerchantOrder[];
}

export interface MerchantRegistrationRequest {
  walletAddress: string;
  businessName: string;
}

export interface CreateMerchantOrderRequest {
  walletAddress: string;
  orderId: string;
  description: string;
  amountCents: number;
}

export interface MerchantStatistics {
  totalSalesCents: number;
  totalOrders: number;
  pendingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
}

export interface MerchantResult {
  success: boolean;
  message: string;
  account: MerchantAccount | null;
  order?: MerchantOrder;
}
