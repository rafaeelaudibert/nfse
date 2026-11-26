import { readFileSync, statSync } from 'node:fs'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { loadCertificate, type Certificate } from './nfse/certificate.ts'
import { Sefin } from './nfse/sefin.ts'

type Session = { certificate: Certificate; client: Sefin }

// Keyed by the file's mtime: a new certificate (or a fixed one) is picked up without a restart,
// and a broken one is not decoded again on every request.
let cached: { mtimeMs: number; session: Session } | { mtimeMs: number; error: Error } | null = null

/** The certificate from CERT_PATH and a SEFIN client for it. */
export function sefin(): Session {
  if (!config.certPath) throw new HttpError(503, 'Set CERT_PATH and CERT_PASSWORD in .env.')
  let mtimeMs: number
  try {
    mtimeMs = statSync(config.certPath).mtimeMs
  } catch {
    throw new HttpError(503, `Certificate not found at ${config.certPath}.`)
  }
  if (cached?.mtimeMs !== mtimeMs) {
    try {
      const certificate = loadCertificate(readFileSync(config.certPath), config.certPassword)
      cached = { mtimeMs, session: { certificate, client: new Sefin(config.environment, certificate) } }
    } catch (e) {
      cached = { mtimeMs, error: new HttpError(503, e instanceof Error ? e.message : String(e)) }
    }
  }
  if ('error' in cached) throw cached.error
  return cached.session
}
