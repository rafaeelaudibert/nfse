/**
 * Local server: the JSON API under /api and, when built, the TanStack app from dist/client.
 * Listens on 127.0.0.1 only. Requests whose Host/Origin is not localhost are refused (DNS
 * rebinding), and writes must be JSON (a cross-site form cannot send that).
 */
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { routes, type Ctx } from './api.ts'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { UpstreamError } from './nfse/sefin.ts'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname)
  } catch {
    return false
  }
}

/** Host must name this machine; Origin, when the browser sends one, too. */
const isLocalRequest = (req: IncomingMessage) => isLocalUrl(`http://${req.headers.host}`) && (!req.headers.origin || isLocalUrl(req.headers.origin))

const compiled = Object.entries(routes).map(([key, handler]) => {
  const [method, path] = key.split(' ')
  const pattern = new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`)
  return { method, pattern, handler }
})

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'))
      } catch {
        reject(new HttpError(400, 'Invalid JSON body.'))
      }
    })
    req.on('error', reject)
  })
}

async function api(req: IncomingMessage, url: URL): Promise<Response> {
  const method = req.method ?? 'GET'
  if (method !== 'GET' && method !== 'DELETE' && !req.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'Send JSON.')
  }
  for (const r of compiled) {
    const m = r.method === method && r.pattern.exec(url.pathname)
    if (!m) continue
    const ctx: Ctx = { params: m.groups ?? {}, query: url.searchParams, body: () => readBody(req) }
    const result = await r.handler(ctx)
    return result instanceof Response ? result : Response.json(result ?? null)
  }
  throw new HttpError(404, 'Not found.')
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

async function staticFile(pathname: string): Promise<Response> {
  const path = normalize(join(config.staticDir, decodeURIComponent(pathname)))
  const candidates = path.startsWith(config.staticDir) && extname(path) ? [path] : []
  for (const file of [...candidates, join(config.staticDir, 'index.html')]) {
    try {
      return new Response(await readFile(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } })
    } catch {
      /* try the next one */
    }
  }
  return new Response('The app is not built. Run `pnpm start`, or `pnpm dev` and open http://localhost:5173.', { status: 404 })
}

async function send(res: ServerResponse, response: Response) {
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  try {
    if (!isLocalRequest(req)) throw new HttpError(403, 'Local access only.')
    await send(res, url.pathname.startsWith('/api/') ? await api(req, url) : await staticFile(url.pathname))
  } catch (e) {
    const status = e instanceof HttpError ? e.status : e instanceof UpstreamError ? 502 : 500
    if (status === 500) console.error(e)
    await send(res, Response.json({ error: e instanceof Error ? e.message : 'Internal error' }, { status }))
  }
}).listen(config.port, '127.0.0.1', () => {
  console.log(`NFS-e (${config.environment}) on http://localhost:${config.port}`)
})
