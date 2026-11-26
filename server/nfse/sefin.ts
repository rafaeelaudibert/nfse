/**
 * SEFIN Nacional client over mTLS — port of PyNFSeNacional's `sefin.SefinClient` (the parts this
 * app uses). SEFIN asks for the client certificate through a TLS renegotiation, which Node's TLS
 * client answers; the server certificate is verified against Node's CA store.
 */
import { gunzipSync, gzipSync } from 'node:zlib'
import { Agent, request } from 'node:https'
import type { Environment } from '../../shared/schemas.ts'
import { ADN_ENDPOINTS, ENDPOINTS } from './constants.ts'
import type { Certificate } from './certificate.ts'

/** SEFIN/ADN failed or answered something unusable (as opposed to a refusal with E-codes). */
export class UpstreamError extends Error {}

/** A network error that proves the request never left (the connection was not opened). */
class NotSentError extends UpstreamError {}

export interface SefinError {
  codigo: string | null
  descricao: string | null
  complemento: string | null
}

export interface EmitResponse {
  ok: boolean
  xml: string | null
  chave: string | null
  nNfse: string | null
  errors: SefinError[]
  alerts: string[]
  message: string | null
}

/** What happened to an event request (cancellation). */
export type EventOutcome = 'registered' | 'refused' | 'not_sent' | 'ambiguous'

export interface EventResponse {
  outcome: EventOutcome
  errors: SefinError[]
  message: string | null
}

const HTTP_HINTS: Record<number, string> = {
  401: 'access refused — usually the A1 certificate (expired or from another CNPJ)',
  403: 'access refused — usually the A1 certificate (expired or from another CNPJ)',
  429: 'too many requests — wait a little and try again',
  500: 'SEFIN internal error',
  502: 'SEFIN is down (gateway)',
  503: 'SEFIN is down (service unavailable)',
  504: 'SEFIN is down (gateway timeout)',
}

const httpFailure = (status: number, context: string) => `${context} (HTTP ${status})${HTTP_HINTS[status] ? ` — ${HTTP_HINTS[status]}` : ''}`

const unzip = (b64: string) => gunzipSync(Buffer.from(b64, 'base64')).toString('utf8')
const zip = (xml: string) => gzipSync(Buffer.from(xml, 'utf8')).toString('base64')
export const tag = (xml: string, name: string) => new RegExp(`<${name}[^>]*>([^<]*)</${name}>`).exec(xml)?.[1].trim() || null

/** SEFIN alternates `erros`/`erro`, a list or a single object, and the case of the fields. */
function parseErrors(data: Record<string, unknown>): SefinError[] {
  let raw = data.erros ?? data.erro ?? []
  if (!Array.isArray(raw)) raw = [raw]
  return (raw as Record<string, string | undefined>[])
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({
      codigo: e.codigo ?? e.Codigo ?? null,
      descricao: e.descricao ?? e.Descricao ?? e.mensagem ?? e.Mensagem ?? null,
      complemento: e.complemento ?? e.Complemento ?? null,
    }))
}

export const errorText = (errors: SefinError[]) =>
  errors.map((e) => `${e.codigo ? `[${e.codigo}] ` : ''}${[e.descricao, e.complemento].filter(Boolean).join(' — ')}`).join(' | ')

interface HttpResponse {
  status: number
  text: string
  json: Record<string, unknown> | null
}

export class Sefin {
  private readonly agent: Agent
  private readonly base: string
  private readonly adn: string

  constructor(environment: Environment, cert: Certificate) {
    this.agent = new Agent({ secureContext: cert.secureContext, keepAlive: true })
    this.base = ENDPOINTS[environment]
    this.adn = ADN_ENDPOINTS[environment]
  }

  private http(method: string, url: string, body?: unknown, timeoutMs = 60_000): Promise<HttpResponse> {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
    return new Promise((resolve, reject) => {
      let connected = false
      const req = request(
        url,
        {
          method,
          agent: this.agent,
          timeout: timeoutMs,
          headers: { accept: 'application/json', ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}) },
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c: Buffer) => chunks.push(c))
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8')
            let json: Record<string, unknown> | null = null
            try {
              const parsed = JSON.parse(text)
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) json = parsed
            } catch {
              /* not JSON */
            }
            resolve({ status: res.statusCode ?? 0, text, json })
          })
          res.on('error', reject)
        },
      )
      req.on('socket', (socket) => {
        if (!socket.connecting) connected = true
        else socket.once('connect', () => (connected = true))
      })
      req.on('timeout', () => req.destroy(new UpstreamError(`no answer from SEFIN in ${timeoutMs / 1000} s`)))
      req.on('error', (e: NodeJS.ErrnoException) => {
        // A TLS alert from the server during the handshake means it refused our client certificate.
        const message = /^ERR_SSL_.*ALERT/.test(e.code ?? '') ? `SEFIN refused the client certificate (${e.code}); it must be an ICP-Brasil A1` : e.message.trim()
        reject(connected ? new UpstreamError(message, { cause: e }) : new NotSentError(`${message} (the request did not leave)`, { cause: e }))
      })
      req.end(payload)
    })
  }

  /** HEAD /dps/{id}: was this DPS already turned into a note? */
  async dpsExists(id: string): Promise<boolean> {
    const r = await this.http('HEAD', `${this.base}/dps/${id}`)
    if (r.status === 200) return true
    if (r.status === 404) return false
    throw new UpstreamError(httpFailure(r.status, 'checking the DPS failed'))
  }

  /** GET /dps/{id} → access key of the note it generated. */
  async dpsKey(id: string): Promise<string | null> {
    const r = await this.http('GET', `${this.base}/dps/${id}`)
    const key = r.status === 200 ? r.json?.chaveAcesso : null
    return typeof key === 'string' ? key : null
  }

  /** GET /nfse/{chave} → the NFS-e XML; null when the key does not exist. */
  async nfse(chave: string): Promise<string | null> {
    const r = await this.http('GET', `${this.base}/nfse/${chave}`)
    if (r.status === 404) return null
    if (r.status !== 200) throw new UpstreamError(httpFailure(r.status, 'fetching the NFS-e failed'))
    const b64 = r.json?.nfseXmlGZipB64
    if (typeof b64 !== 'string') throw new UpstreamError('fetching the NFS-e: response without the XML')
    return unzip(b64)
  }

  /** POST /nfse with the signed DPS. */
  async emit(signedDps: string): Promise<EmitResponse> {
    const r = await this.http('POST', `${this.base}/nfse`, { dpsXmlGZipB64: zip(signedDps) })
    const fail = (message: string, errors: SefinError[] = []): EmitResponse => ({ ok: false, xml: null, chave: null, nNfse: null, errors, alerts: [], message })
    if (!r.json) return fail(httpFailure(r.status, 'non-JSON response'))
    const errors = parseErrors(r.json)
    if (errors.length) return fail(errorText(errors), errors)
    const b64 = r.json.nfseXmlGZipB64
    if (typeof b64 !== 'string' || !b64) {
      return fail(r.status >= 500 || r.status in HTTP_HINTS ? httpFailure(r.status, 'SEFIN') : 'response without the NFS-e XML')
    }
    const xml = unzip(b64)
    const alerts = ((r.json.alertas as Record<string, string>[] | undefined) ?? [])
      .map((a) => a.descricao ?? a.Descricao ?? a.mensagem ?? a.Mensagem)
      .filter((a): a is string => Boolean(a))
    return { ok: true, xml, chave: (r.json.chaveAcesso as string | undefined) ?? tag(xml, 'chNFSe'), nNfse: tag(xml, 'nNFSe'), errors: [], alerts, message: null }
  }

  /** POST /nfse/{chave}/eventos. One request, never retried; the outcome says what happened. */
  async registerEvent(chave: string, signedEvent: string): Promise<EventResponse> {
    let r: HttpResponse
    try {
      r = await this.http('POST', `${this.base}/nfse/${chave}/eventos`, { pedidoRegistroEventoXmlGZipB64: zip(signedEvent) }, 90_000)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      return { outcome: e instanceof NotSentError ? 'not_sent' : 'ambiguous', errors: [], message }
    }
    // Without a readable body, 5xx/408 may have been processed; 4xx is the edge refusing.
    const maybe = r.status >= 500 || r.status === 408
    if (!r.json) return { outcome: maybe ? 'ambiguous' : 'refused', errors: [], message: httpFailure(r.status, 'non-JSON response') }
    const errors = parseErrors(r.json)
    if (errors.length) return { outcome: 'refused', errors, message: errorText(errors) }
    if (!r.json.eventoXmlGZipB64) {
      const ambiguous = !(r.status >= 400 && r.status < 500) || r.status === 408
      return { outcome: ambiguous ? 'ambiguous' : 'refused', errors: [], message: httpFailure(r.status, 'response without the event') }
    }
    return { outcome: 'registered', errors: [], message: null }
  }

  /** GET /nfse/{chave}/eventos/{type}/1 → is that event registered on the note? */
  async eventRegistered(chave: string, type: string): Promise<boolean> {
    const r = await this.http('GET', `${this.base}/nfse/${chave}/eventos/${type}/1`)
    if (r.status === 404 && r.json) return false
    if (r.status !== 200) throw new UpstreamError(httpFailure(r.status, `checking event ${type}`))
    const events = r.json?.eventos
    if (!Array.isArray(events)) throw new UpstreamError(`checking event ${type}: response without the event list`)
    return events.length > 0
  }

  /** GET {adn}/parametrizacao/… → the JSON, or null on the ADN's own 404 ("no such parameter"). */
  private async parametrizacao(path: string, context: string, expectedKey: string): Promise<Record<string, unknown> | null> {
    const r = await this.http('GET', `${this.adn}/parametrizacao/${path}`)
    if (r.status !== 200 && r.status !== 404) throw new UpstreamError(httpFailure(r.status, context))
    if (!r.json) throw new UpstreamError(`${context}: non-JSON response (HTTP ${r.status})`)
    if (r.status === 404) {
      if (expectedKey in r.json || r.json.mensagem || r.json.Mensagem) return null
      throw new UpstreamError(`${context} (HTTP 404 without the ADN's answer)`)
    }
    if (!(expectedKey in r.json)) throw new UpstreamError(`${context}: response without '${expectedKey}'`)
    return r.json
  }

  async convenio(municipio: string): Promise<Record<string, unknown> | null> {
    const data = await this.parametrizacao(`${municipio}/convenio`, 'municipality agreement lookup failed', 'parametrosConvenio')
    return (data?.parametrosConvenio as Record<string, unknown> | undefined) ?? null
  }

  /** ISS rates for `code` (cTribNac + cTribMun as 00.00.00.000) at a competência. Empty = not administered. */
  async rates(municipio: string, code: string, competencia: string): Promise<Record<string, unknown>[]> {
    const path = `${municipio}/${encodeURIComponent(code)}/${encodeURIComponent(`${competencia}T12:00:00`)}/aliquota`
    const data = await this.parametrizacao(path, 'ISS rate lookup failed', 'aliquotas')
    const list = (data?.aliquotas as Record<string, unknown> | undefined)?.[code]
    return Array.isArray(list) ? list : []
  }
}
