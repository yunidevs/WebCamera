import { describe, expect, it } from "vitest";
import {
  registerSchema,
  loginSchema,
  reportSchema,
  sessionRequestSchema,
  purchaseSchema,
  preferencesSchema,
  discoveryFilterSchema,
  creditPackageSchema,
} from "./index.js";

const validRegister = {
  email: "user@example.com",
  password: "password123",
  displayName: "Test User",
  username: "testuser",
  dateOfBirth: "1995-05-20",
  acceptTerms: true as const,
};

describe("registerSchema", () => {
  it("accepts valid input", () => {
    expect(registerSchema.safeParse(validRegister).success).toBe(true);
  });
  it("rejects short password", () => {
    expect(registerSchema.safeParse({ ...validRegister, password: "short" }).success).toBe(false);
  });
  it("rejects missing terms acceptance", () => {
    expect(registerSchema.safeParse({ ...validRegister, acceptTerms: false }).success).toBe(false);
  });
  it("rejects invalid username chars", () => {
    expect(registerSchema.safeParse({ ...validRegister, username: "bad user!" }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("requires email and password", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "nope", password: "x" }).success).toBe(false);
  });
});

describe("reportSchema", () => {
  it("requires description >= 10 chars", () => {
    const base = { reportedUserId: crypto.randomUUID(), category: "SPAM" as const };
    expect(reportSchema.safeParse({ ...base, description: "short" }).success).toBe(false);
    expect(reportSchema.safeParse({ ...base, description: "this is a valid report description" }).success).toBe(true);
  });
});

describe("sessionRequestSchema", () => {
  it("enforces duration bounds", () => {
    const base = { creatorId: crypto.randomUUID() };
    expect(sessionRequestSchema.safeParse({ ...base, durationMinutes: 0 }).success).toBe(false);
    expect(sessionRequestSchema.safeParse({ ...base, durationMinutes: 121 }).success).toBe(false);
    expect(sessionRequestSchema.safeParse({ ...base, durationMinutes: 30 }).success).toBe(true);
  });
});

describe("purchaseSchema", () => {
  it("requires packageId", () => {
    expect(purchaseSchema.safeParse({ packageId: "pkg_100" }).success).toBe(true);
    expect(purchaseSchema.safeParse({}).success).toBe(false);
  });
});

describe("preferencesSchema", () => {
  it("accepts partial updates", () => {
    expect(preferencesSchema.safeParse({ socialEnabled: false }).success).toBe(true);
    expect(preferencesSchema.safeParse({ matchingCountries: ["US", "toolong"] }).success).toBe(false);
  });
});

describe("monetization filters", () => {
  it("accepts women-only Discover filters", () => {
    expect(discoveryFilterSchema.safeParse({ gender: "FEMALE", page: 1, pageSize: 24 }).success).toBe(true);
  });
  it("rejects invalid package prices", () => {
    expect(creditPackageSchema.safeParse({
      id: "starter",
      credits: 0,
      priceUsdCents: -1,
      label: "",
    }).success).toBe(false);
  });
});
