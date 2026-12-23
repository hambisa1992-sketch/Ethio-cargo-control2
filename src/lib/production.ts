// Production safety switches. Anything not explicitly "development" counts as production.
export const isProduction = (env: NodeJS.ProcessEnv = process.env) => env.NODE_ENV !== 'development';

// Demonstration records must never reach a live public site unless explicitly requested.
export const demoDataEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  env.ECC_ENABLE_DEMO_DATA === 'true' || !isProduction(env);

// In production the first administrator must be pinned by a server-side secret or email.
export const bootstrapConfigured = (env: NodeJS.ProcessEnv = process.env) =>
  !isProduction(env) ||
  Boolean((env.ECC_BOOTSTRAP_ADMIN_SECRET || '').trim() || (env.ECC_BOOTSTRAP_ADMIN_EMAIL || '').trim());
