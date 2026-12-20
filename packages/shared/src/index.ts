// Socket.IO event names shared between API and web.
export const SOCKET_EVENTS = {
  // matching
  MATCHING_JOIN: "matching:join",
  MATCHING_LEAVE: "matching:leave",
  MATCHING_FOUND: "matching:found",
  MATCHING_SEARCHING: "matching:searching",
  MATCHING_TIMEOUT: "matching:timeout",
  // calls
  CALL_INCOMING: "call:incoming",
  CALL_ACCEPTED: "call:accepted",
  CALL_REJECTED: "call:rejected",
  CALL_ENDED: "call:ended",
  CALL_PARTICIPANT_DISCONNECTED: "call:participant-disconnected",
  CALL_NEXT: "call:next",
  CALL_RECONNECTING: "call:reconnecting",
  PRESENCE_CHANGED: "presence:changed",
  // private sessions
  PRIVATE_SESSION_REQUESTED: "private-session:requested",
  PRIVATE_SESSION_ACCEPTED: "private-session:accepted",
  PRIVATE_SESSION_REJECTED: "private-session:rejected",
  PRIVATE_SESSION_STARTED: "private-session:started",
  PRIVATE_SESSION_ENDED: "private-session:ended",
  // misc
  WALLET_UPDATED: "wallet:updated",
  NOTIFICATION_NEW: "notification:new",
  CHAT_MESSAGE: "chat:message",
} as const;

export type SocketEvent = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

// Credit packages (DEMO pricing hypotheses — see spec §6.1)
export const CREDIT_PACKAGES = [
  { id: "pkg_100", credits: 100, priceUsdCents: 499, label: "100 credits" },
  { id: "pkg_220", credits: 220, priceUsdCents: 999, label: "220 credits" },
  { id: "pkg_480", credits: 480, priceUsdCents: 1999, label: "480 credits" },
  { id: "pkg_1000", credits: 1000, priceUsdCents: 3999, label: "1,000 credits" },
] as const;

export const CREDIT_VALUE_USD_CENTS = 5; // $0.05 per credit

// Private session rate limits (credits per minute) — spec §6.2
export const RATE_TIERS = {
  BASIC: 10,
  STANDARD: 20,
  PREMIUM: 30,
} as const;

export const DEFAULT_PLATFORM_COMMISSION_PERCENT = 30;
export const CREATOR_SHARE_PERCENT = 100 - DEFAULT_PLATFORM_COMMISSION_PERCENT;
