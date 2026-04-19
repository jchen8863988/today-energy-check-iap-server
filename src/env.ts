import 'dotenv/config';

export const ENV = {
  PORT: Number(process.env.PORT ?? '8787'),
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? '*',

  // Apple
  APPLE_SHARED_SECRET: process.env.APPLE_SHARED_SECRET ?? '',
  APPLE_USE_PRODUCTION_FIRST: (process.env.APPLE_USE_PRODUCTION_FIRST ?? 'true') === 'true',

  // Google Play
  GOOGLE_SERVICE_ACCOUNT_JSON: process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '',

  // AI (optional)
  OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
  OPENAI_MODEL: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',

  // Family sharing (optional)
  FAMILY_SHARE_BASE_URL: process.env.FAMILY_SHARE_BASE_URL ?? '',
};

