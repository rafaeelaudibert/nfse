import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Local settings live in .env (see .env.example): the certificate and the SEFIN environment.
if (existsSync('.env')) process.loadEnvFile('.env')

const env = process.env

export const config = {
  port: Number(env.PORT ?? 8787),
  environment: env.NFSE_ENVIRONMENT === 'producao' ? ('producao' as const) : ('homologacao' as const),
  certPath: env.CERT_PATH ? resolve(env.CERT_PATH) : null,
  certPassword: env.CERT_PASSWORD ?? '',
  dataDir: resolve(env.DATA_DIR ?? 'data'),
  staticDir: resolve('dist/client'),
}

mkdirSync(config.dataDir, { recursive: true })
