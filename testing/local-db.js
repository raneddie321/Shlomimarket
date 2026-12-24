// Preload with --import to run against an in-memory PostgreSQL instead of Neon.
import { registerHooks } from 'node:module'
const url = new URL('./pglite-neon.js', import.meta.url).href
process.env.DATABASE_URL = 'postgres://local.invalid/test'
process.env.MARKET_SPACE ||= 'staging'
process.env.STORE_OWNER_PASSWORD ||= 'local-test-owner'
registerHooks({
  resolve: (name, context, next) =>
    name === '@neondatabase/serverless'
      ? { url, shortCircuit: true }
      : next(name, context),
})
