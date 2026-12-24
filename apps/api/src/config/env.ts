import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(4000),
  PORT: z.coerce.number().optional(), // Render/PaaS inject this; takes precedence over API_PORT
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  EXTRA_ORIGINS: z.string().default(''), // comma-separated extra allowed origins
  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),
  LIVEKIT_URL: z.string().default('ws://localhost:7880'),
  LIVEKIT_API_KEY: z.string().default('devkey'),
  LIVEKIT_API_SECRET: z.string().default('secret'),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@promeethub.app'),
  PAYMENTS_MODE: z.enum(['demo', 'mercadopago']).default('demo'),
  MERCADOPAGO_ACCESS_TOKEN: z.string().optional(),
  MERCADOPAGO_WEBHOOK_SECRET: z.string().optional(),
  MERCADOPAGO_CURRENCY: z.enum(['UYU', 'USD']).default('UYU'),
  // UYU charged per 1 USD of package price — keep in sync with MP account FX.
  MERCADOPAGO_UYU_PER_USD: z.coerce.number().positive().default(42),
  PAYMENTS_SUCCESS_URL: z.string().url().optional(),
  PAYMENTS_FAILURE_URL: z.string().url().optional(),
  PAYMENTS_PENDING_URL: z.string().url().optional(),
  PAYMENTS_WEBHOOK_URL: z.string().url().optional(),
  MAIL_PROVIDER: z.enum(['console', 'smtp']).default('console'),
  SMTP_URL: z.string().optional(),
  VERIFICATION_PROVIDER: z.enum(['manual']).default('manual'),
  PLATFORM_COMMISSION_PERCENT: z.coerce.number().int().min(0).max(90).default(30),
  CREDIT_VALUE_USD_CENTS: z.coerce.number().int().default(5),
  RATE_LIMIT_AUTH: z.coerce.number().int().positive().optional(),
  RATE_LIMIT_API: z.coerce.number().int().positive().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(), // Google OAuth web client ID (audience check)
  // Dev-only escape hatch for automated tests — must NEVER be enabled in production.
  // Allows POST /auth/google with credential "devmock:<email>[:<name>]".
  AUTH_DEV_MOCK_GOOGLE: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
