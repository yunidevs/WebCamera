import type { CorsOptions } from 'cors';
import { env } from './env.js';

const extra = env.EXTRA_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
const allowed = new Set([env.WEB_ORIGIN, ...extra]);

// In development also allow any localhost / 127.0.0.1 origin (any port) so the
// app works whether opened via localhost, 127.0.0.1, or a preview proxy.
const isLocal = (origin: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);

export const allowedOrigin: CorsOptions['origin'] = (origin, callback) => {
  if (!origin) return callback(null, true); // same-origin / non-browser
  if (allowed.has(origin) || (env.NODE_ENV !== 'production' && isLocal(origin))) {
    return callback(null, true);
  }
  callback(new Error('Not allowed by CORS'));
};
