import { Container, getContainer } from '@cloudflare/containers'
import { HTTPException } from 'hono/http-exception'
import type { Environment } from '../shared/schemas'

/**
 * Durable Object that owns the Python gateway container (container/server.py).
 *
 * SEFIN asks for the client certificate through a TLS renegotiation, which `fetch` in Workers
 * cannot answer, so signing and mTLS happen in the container. One instance is enough: issuing is
 * manual and low-volume, and the container sleeps after 10 idle minutes.
 */
export class SefinGateway extends Container<Env> {
  defaultPort = 8080
  sleepAfter = '10m'
  enableInternet = true
}

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind?: string,
  ) {
    super(message)
  }
}

/** The A1 certificate, stored as CERT_PFX_B64_1..N because a secret holds at most 5 KB. */
export function readCertificate(env: Env): { pfx: string; password: string } {
  const parts = Object.keys(env)
    .map((k) => /^CERT_PFX_B64_(\d+)$/.exec(k))
    .filter((m): m is RegExpExecArray => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((m) => (env as unknown as Record<string, string>)[m[0]] ?? '')
  const pfx = parts.join('').replace(/\s/g, '')
  if (!pfx || env.CERT_PASSWORD === undefined) {
    throw new HTTPException(503, { message: 'The A1 certificate is not configured. Run `pnpm certificate <file.pfx>`.' })
  }
  return { pfx, password: env.CERT_PASSWORD }
}

function stub(env: Env) {
  // The generated binding type is untyped; the class above is what backs it.
  return getContainer(env.SEFIN as unknown as DurableObjectNamespace<SefinGateway>, 'sefin-gateway')
}

async function post(env: Env, path: string, body: unknown): Promise<Response> {
  const res = await stub(env).fetch(
    new Request(`http://gateway${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  if (!res.ok) {
    let message = `Gateway HTTP ${res.status}`
    let kind: string | undefined
    try {
      const data = (await res.json()) as { error?: string; kind?: string }
      message = data.error ?? message
      kind = data.kind
    } catch {
      /* not JSON */
    }
    throw new GatewayError(message, res.status, kind)
  }
  return res
}

export async function gatewayJson<T>(env: Env, path: string, body: Record<string, unknown>, environment?: Environment): Promise<T> {
  const res = await post(env, path, { ...body, environment, certificate: readCertificate(env) })
  return (await res.json()) as T
}

export async function gatewayPdf(env: Env, xml: string): Promise<ArrayBuffer> {
  const res = await post(env, '/danfse', { xml })
  return res.arrayBuffer()
}

// Shapes returned by container/server.py (fields of PyNFSeNacional's dataclasses).
export interface GatewayNota {
  status: 'ok' | 'ja_emitida' | 'erro'
  emitida: boolean
  numero_nfse: string | null
  chave_acesso: string | null
  nfse_xml: string | null
  id_dps: string | null
  erro_msg: string | null
  erros: { codigo?: string | null; descricao?: string | null; complemento?: string | null }[]
  alertas: string[]
}

export interface GatewayCancel {
  ok: boolean
  cancelada: boolean
  ambiguo: boolean
  desfecho: string
  erro_codigo: string | null
  erro_msg: string | null
  erros: { codigo?: string | null; descricao?: string | null }[]
  ja_estava_cancelada: boolean
}

export interface GatewayCertificate {
  holder: string
  document: string | null
  documentType: string | null
  cnpj: string | null
  notAfter: string
}
