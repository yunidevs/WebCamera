import { z } from "zod";

// ---- Auth ----
export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  displayName: z.string().min(2).max(50),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, "alphanumeric and underscores only"),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => {
      const d = new Date(v);
      return !isNaN(d.getTime()) && d < new Date();
    }, "invalid date"),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: "You must accept the terms" }),
  }),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

// ---- Google OAuth ----
export const googleAuthSchema = z.object({
  credential: z.string().min(10).max(8192),
});
export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;

export const GENDERS = ["MALE", "FEMALE"] as const;
export type Gender = (typeof GENDERS)[number];

// ---- Onboarding (post-OAuth profile setup) ----
export const onboardingSchema = z.object({
  alias: z
    .string()
    .min(2)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, "letters, numbers and underscores only"),
  gender: z.enum(GENDERS),
  interestedIn: z.array(z.enum(GENDERS)).min(1).max(2),
  age: z.number().int().min(18, "You must be at least 18").max(120),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const matchingPreferencesSchema = z.object({
  gender: z.enum(GENDERS),
  interestedIn: z.array(z.enum(GENDERS)).min(1).max(2),
});
export type MatchingPreferencesInput = z.infer<typeof matchingPreferencesSchema>;
export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8).max(128),
});

// ---- Profiles ----
export const profileUpdateSchema = z.object({
  displayName: z.string().min(2).max(50).optional(),
  bio: z.string().max(500).optional(),
  country: z.string().length(2).optional(), // ISO 3166-1 alpha-2
  languages: z.array(z.string().min(2).max(10)).max(10).optional(),
  avatarUrl: z.string().max(500).refine((v) => v === "" || z.string().url().safeParse(v).success || v.startsWith("/"), "Invalid avatar URL").optional(),
  isPublic: z.boolean().optional(),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const preferencesSchema = z.object({
  matchingLanguages: z.array(z.string()).max(10).optional(),
  matchingCountries: z.array(z.string().length(2)).max(20).optional(),
  socialEnabled: z.boolean().optional(),
  privateEnabled: z.boolean().optional(),
  showCountry: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  locale: z.enum(["es", "en"]).optional(),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

// ---- Matching / calls ----
export const matchingJoinSchema = z.object({
  environment: z.enum(["SOCIAL"]).default("SOCIAL"),
  languages: z.array(z.string()).optional(),
});
export type MatchingJoinInput = z.infer<typeof matchingJoinSchema>;

// ---- Reports / blocks ----
export const reportSchema = z.object({
  reportedUserId: z.string().uuid(),
  category: z.enum([
    "HARASSMENT",
    "SPAM",
    "INAPPROPRIATE_CONTENT",
    "FRAUD",
    "UNDERAGE",
    "OTHER",
  ]),
  description: z.string().min(10).max(2000),
  sessionId: z.string().uuid().optional(),
});
export type ReportInput = z.infer<typeof reportSchema>;

export const blockSchema = z.object({
  userId: z.string().uuid(),
});

// ---- Private sessions ----
export const sessionRequestSchema = z.object({
  creatorId: z.string().uuid(),
  durationMinutes: z.number().int().min(1).max(120),
  message: z.string().max(500).optional(),
});
export type SessionRequestInput = z.infer<typeof sessionRequestSchema>;

// ---- Wallet / credits ----
export const purchaseSchema = z.object({
  packageId: z.string().min(1).max(50),
  // Only Mercado Pago is supported — anything else fails validation.
  method: z.literal("MERCADOPAGO").optional(),
});
export type PurchaseInput = z.infer<typeof purchaseSchema>;

// ---- Creator profile ----
export const creatorProfileSchema = z.object({
  displayName: z.string().min(2).max(50),
  bio: z.string().max(1000).optional(),
  rateTier: z.enum(["BASIC", "STANDARD", "PREMIUM"]),
  isAvailable: z.boolean().optional(),
});
export type CreatorProfileInput = z.infer<typeof creatorProfileSchema>;

// ---- Admin ----
export const commissionSchema = z.object({
  platformCommissionPercent: z.number().int().min(0).max(90),
});
export const creditPackageSchema = z.object({
  id: z.string().min(1).max(50),
  credits: z.number().int().positive(),
  priceUsdCents: z.number().int().positive(),
  label: z.string().min(1).max(100),
  active: z.boolean().optional(),
});
export const moderationActionSchema = z.object({
  caseId: z.string().uuid(),
  action: z.enum(["SUSPEND_USER", "WARN_USER", "DISMISS", "ESCALATE"]),
  notes: z.string().max(2000).optional(),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationInput = z.infer<typeof paginationSchema>;

export const discoveryFilterSchema = paginationSchema.extend({
  gender: z.enum(["ALL", "MALE", "FEMALE"]).default("ALL"),
  online: z.enum(["ALL", "ONLINE"]).default("ALL"),
  ageMin: z.coerce.number().int().min(18).max(120).optional(),
  ageMax: z.coerce.number().int().min(18).max(120).optional(),
  country: z.string().length(2).optional(),
  q: z.string().trim().max(100).optional(),
});
