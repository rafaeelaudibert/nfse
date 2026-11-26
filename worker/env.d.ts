// Secrets and local-only variables that `wrangler types` cannot see.
interface SecretsEnv {
  CERT_PASSWORD?: string
  /** Set only in .dev.vars: skips the Cloudflare Access check during local development. */
  DEV_BYPASS_ACCESS?: string
  DEV_USER_EMAIL?: string
  [chunk: `CERT_PFX_B64_${number}`]: string | undefined
}

interface Env extends SecretsEnv {}

declare namespace Cloudflare {
  interface Env extends SecretsEnv {}
}
