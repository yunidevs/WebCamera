export type Role = "USER" | "CREATOR" | "MODERATOR" | "ADMIN";

export type Environment = "SOCIAL" | "PRIVATE";

export type VerificationStatus =
  | "UNVERIFIED"
  | "PENDING"
  | "VERIFIED"
  | "REJECTED"
  | "SUSPENDED";

export type SessionStatus =
  | "PENDING"
  | "ACTIVE"
  | "ENDED"
  | "CANCELLED"
  | "DISPUTED"
  | "REFUNDED";

export type RequestStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED";

export type TransactionType =
  | "PURCHASE"
  | "CREDIT_RESERVATION"
  | "SESSION_CHARGE"
  | "CREATOR_EARNING"
  | "PLATFORM_COMMISSION"
  | "REFUND"
  | "PAYOUT"
  | "ADJUSTMENT";

export type TransactionStatus = "PENDING" | "COMPLETED" | "FAILED" | "REVERSED";

export type ReportStatus = "OPEN" | "IN_REVIEW" | "RESOLVED" | "DISMISSED";

export type ReportCategory =
  | "HARASSMENT"
  | "SPAM"
  | "INAPPROPRIATE_CONTENT"
  | "FRAUD"
  | "UNDERAGE"
  | "OTHER";

export type AvailabilityStatus = "ONLINE" | "BUSY" | "OFFLINE";

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export interface CreditPackage {
  id: string;
  credits: number;
  priceUsdCents: number;
  label: string;
  active: boolean;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
