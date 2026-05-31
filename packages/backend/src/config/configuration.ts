/** Centralised, typed access to environment configuration. */
export interface AppConfiguration {
  databaseUrl: string;
  stripeSecretKey: string;
  stripeWebhookSecret: string;
  coinbaseApiKey: string;
  coinbaseWebhookSecret: string;
  sesFromEmail: string;
  /** Public base URL of the SPA (pay page lives here). */
  appBaseUrl: string;
  /** Base URL of the API (used in emails / return URLs). */
  apiBaseUrl: string;
  /** Allowed CORS origin for the SPA. */
  corsOrigin: string;
  /** When true, email/payment providers are stubbed and only logged. */
  devMode: boolean;
}

export default (): AppConfiguration => ({
  databaseUrl: process.env.DATABASE_URL ?? '',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? '',
  coinbaseApiKey: process.env.COINBASE_API_KEY ?? '',
  coinbaseWebhookSecret: process.env.COINBASE_WEBHOOK_SECRET ?? '',
  sesFromEmail: process.env.SES_FROM_EMAIL ?? 'invoices@rain-spiro-demo.click',
  appBaseUrl: process.env.APP_BASE_URL ?? 'http://localhost:5173',
  apiBaseUrl: process.env.API_BASE_URL ?? 'http://localhost:3000',
  corsOrigin: process.env.CORS_ORIGIN ?? process.env.APP_BASE_URL ?? 'http://localhost:5173',
  devMode: (process.env.DEV_MODE ?? 'true').toLowerCase() === 'true',
});
