import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const booleanFromString = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return val.toLowerCase() === 'true' || val === '1';
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1).default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1).default('krikbuzz_live'),
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  DB_SSL: booleanFromString.default(false),
  DB_SSL_REJECT_UNAUTHORIZED: booleanFromString.default(false),
  DB_SSL_CA_BASE64: z.string().default(''),

  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-change-me-jwt-secret-key'),
  JWT_EXPIRES_IN: z.string().default('7d'),

  SIMULATOR_ENABLED: booleanFromString.default(true),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(200).max(3000).default(2500),
  DEMO_MATCH_ID: z.string().min(1).max(64).default('demo'),
  DEMO_OVERS_LIMIT: z.coerce.number().int().min(1).max(50).default(20),

  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(4500),

  SEED_ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.live'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('ChangeMeAdmin123!'),
  SEED_FAN_EMAIL: z.string().email().default('fan@krikbuzz.live'),
  SEED_FAN_PASSWORD: z.string().min(8).default('ChangeMeFan123!'),
});

export function loadEnv(overrides = {}) {
  const parsed = envSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const cfg = parsed.data;
  if (
    cfg.NODE_ENV === 'production' &&
    cfg.JWT_SECRET === 'dev-only-change-me-jwt-secret-key'
  ) {
    throw new Error('JWT_SECRET must be explicitly set in production');
  }

  return Object.freeze({
    ...cfg,
    allowedOrigins: cfg.CLIENT_ORIGIN.split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  });
}

export const env = loadEnv();
