import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { z } from 'zod'
import {
  cancelRequestSchema,
  clientSchema,
  CURRENCIES,
  issueRequestSchema,
  settingsSchema,
  templateSchema,
  type Currency,
  type Status,
} from '../shared/schemas'
import { accessAuth } from './access'
import {
  archiveClient,
  archiveTemplate,
  getClient,
  getInvoiceRow,
  getSettings,
  getTemplate,
  listClients,
  listInvoices,
  listTemplates,
  saveSettings,
  toInvoice,
  updateInvoice,
  upsertClient,
  upsertTemplate,
} from './db'
import { GatewayError, gatewayJson, gatewayPdf, type GatewayCancel, type GatewayCertificate } from './gateway'
import { issueInvoice, sendInvoice, todayInBrazil } from './invoices'
import { issuerPayload } from './payload'
import { ptax } from './ptax'
import { environmentOf, type AppEnv } from './types'

export { SefinGateway } from './gateway'

async function parse<S extends z.ZodType>(schema: S, req: Request | { json(): Promise<unknown> }): Promise<z.infer<S>> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    throw new HTTPException(400, { message: 'Invalid JSON body.' })
  }
  const result = schema.safeParse(body)
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
    throw new HTTPException(400, { message: issues.join('; ') })
  }
  return result.data
}

const app = new Hono<AppEnv>().basePath('/api')

app.use('*', accessAuth)

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  if (err instanceof GatewayError) return c.json({ error: err.message }, err.status === 400 ? 400 : 502)
  console.error(err)
  return c.json({ error: err instanceof Error ? err.message : 'Internal error' }, 500)
})

// ── status & settings ─────────────────────────────────────────────────────────────────────────

app.get('/status', async (c) => {
  const settings = await getSettings(c.env.DB)
  const status: Status = {
    environment: environmentOf(c.env),
    user: c.get('user'),
    settingsComplete: settings !== null,
    certificate: null,
  }
  return c.json(status)
})

/** Opens the certificate inside the gateway (starts the container if it is asleep). */
app.get('/certificate', async (c) => {
  const settings = await getSettings(c.env.DB)
  try {
    const cert = await gatewayJson<GatewayCertificate>(c.env, '/certificate', {})
    return c.json({
      ok: true as const,
      holder: cert.holder,
      cnpj: cert.cnpj,
      notAfter: cert.notAfter,
      matchesIssuer: settings ? cert.cnpj === settings.cnpj : null,
    })
  } catch (e) {
    return c.json({ ok: false as const, error: e instanceof Error ? e.message : String(e) })
  }
})

app.get('/settings', async (c) => c.json(await getSettings(c.env.DB)))

app.put('/settings', async (c) => {
  const data = await parse(settingsSchema, c.req)
  await saveSettings(c.env.DB, data)
  return c.json(data)
})

/** Municipality agreement (is it on the national issuers?) for the issuer's city. */
app.get('/convenio', async (c) => {
  const settings = await getSettings(c.env.DB)
  if (!settings) throw new HTTPException(400, { message: 'Fill in the issuer settings first.' })
  return c.json(await gatewayJson(c.env, '/convenio', { issuer: issuerPayload(settings), municipio: settings.municipio }, environmentOf(c.env)))
})

/** ISS rate the municipality parametrized for a service code, at a competência date. */
app.get('/aliquota', async (c) => {
  const settings = await getSettings(c.env.DB)
  if (!settings) throw new HTTPException(400, { message: 'Fill in the issuer settings first.' })
  const cTribNac = (c.req.query('cTribNac') ?? '').replace(/\D/g, '')
  const cTribMun = (c.req.query('cTribMun') ?? '').replace(/\D/g, '') || '000'
  if (cTribNac.length !== 6 || cTribMun.length !== 3) throw new HTTPException(400, { message: 'cTribNac (6 digits) and cTribMun (3 digits) required.' })
  const codigo = `${cTribNac.slice(0, 2)}.${cTribNac.slice(2, 4)}.${cTribNac.slice(4, 6)}.${cTribMun}`
  const competencia = c.req.query('competencia') || todayInBrazil()
  return c.json(await gatewayJson(c.env, '/aliquota', { issuer: issuerPayload(settings), codigo, competencia }, environmentOf(c.env)))
})

app.get('/exchange-rate', async (c) => {
  const currency = (c.req.query('currency') ?? '') as Currency
  if (!(currency in CURRENCIES) || currency === 'BRL') throw new HTTPException(400, { message: 'Unsupported currency.' })
  const date = c.req.query('date') || todayInBrazil()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HTTPException(400, { message: 'date must be YYYY-MM-DD.' })
  const settings = await getSettings(c.env.DB)
  const type = (c.req.query('type') as 'compra' | 'venda' | undefined) ?? settings?.exchangeRateType ?? 'compra'
  return c.json(await ptax(currency, date, type))
})

// ── clients ───────────────────────────────────────────────────────────────────────────────────

app.get('/clients', async (c) => c.json(await listClients(c.env.DB)))

app.post('/clients', async (c) => c.json(await upsertClient(c.env.DB, crypto.randomUUID(), await parse(clientSchema, c.req)), 201))

app.get('/clients/:id', async (c) => {
  const client = await getClient(c.env.DB, c.req.param('id'))
  if (!client) throw new HTTPException(404, { message: 'Client not found.' })
  return c.json(client)
})

app.put('/clients/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await getClient(c.env.DB, id))) throw new HTTPException(404, { message: 'Client not found.' })
  return c.json(await upsertClient(c.env.DB, id, await parse(clientSchema, c.req)))
})

app.delete('/clients/:id', async (c) => {
  await archiveClient(c.env.DB, c.req.param('id'))
  return c.body(null, 204)
})

// ── templates ─────────────────────────────────────────────────────────────────────────────────

async function validateTemplate(env: Env, data: z.infer<typeof templateSchema>) {
  const client = await getClient(env.DB, data.clientId)
  if (!client) throw new HTTPException(400, { message: 'Client not found.' })
  if (client.kind === 'foreign' && data.currency === 'BRL') {
    throw new HTTPException(400, { message: 'Invoices for foreign clients (exports) need a foreign currency.' })
  }
  if (client.kind === 'foreign' && !data.export) data.export = { mode: '1', relationship: '0', resultCountry: '' }
  if (client.kind === 'br') data.export = null
  return data
}

app.get('/templates', async (c) => c.json(await listTemplates(c.env.DB)))

app.post('/templates', async (c) => {
  const data = await validateTemplate(c.env, await parse(templateSchema, c.req))
  return c.json(await upsertTemplate(c.env.DB, crypto.randomUUID(), data), 201)
})

app.get('/templates/:id', async (c) => {
  const template = await getTemplate(c.env.DB, c.req.param('id'))
  if (!template) throw new HTTPException(404, { message: 'Template not found.' })
  return c.json(template)
})

app.put('/templates/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await getTemplate(c.env.DB, id))) throw new HTTPException(404, { message: 'Template not found.' })
  const data = await validateTemplate(c.env, await parse(templateSchema, c.req))
  return c.json(await upsertTemplate(c.env.DB, id, data))
})

app.delete('/templates/:id', async (c) => {
  await archiveTemplate(c.env.DB, c.req.param('id'))
  return c.body(null, 204)
})

// ── invoices ──────────────────────────────────────────────────────────────────────────────────

app.get('/invoices', async (c) => {
  const limit = Math.min(Number(c.req.query('limit') ?? 50) || 50, 200)
  return c.json(
    await listInvoices(c.env.DB, {
      environment: environmentOf(c.env),
      templateId: c.req.query('templateId'),
      status: c.req.query('status'),
      before: c.req.query('before'),
      limit,
    }),
  )
})

app.post('/invoices', async (c) => {
  const invoice = await issueInvoice(c.env, c.get('user'), await parse(issueRequestSchema, c.req))
  return c.json(invoice, invoice.status === 'issued' ? 201 : invoice.status === 'rejected' ? 422 : 202)
})

app.get('/invoices/:id', async (c) => {
  const row = await getInvoiceRow(c.env.DB, c.req.param('id'))
  if (!row) throw new HTTPException(404, { message: 'Invoice not found.' })
  return c.json(toInvoice(row))
})

app.post('/invoices/:id/retry', async (c) => {
  const row = await getInvoiceRow(c.env.DB, c.req.param('id'))
  if (!row) throw new HTTPException(404, { message: 'Invoice not found.' })
  if (row.status === 'issued' || row.status === 'cancelled') throw new HTTPException(409, { message: `Invoice is already ${row.status}.` })
  const invoice = await sendInvoice(c.env, row.id, row.status === 'rejected')
  return c.json(invoice, invoice.status === 'issued' ? 200 : invoice.status === 'rejected' ? 422 : 202)
})

app.post('/invoices/:id/cancel', async (c) => {
  const row = await getInvoiceRow(c.env.DB, c.req.param('id'))
  if (!row) throw new HTTPException(404, { message: 'Invoice not found.' })
  if (row.status !== 'issued' || !row.chave) throw new HTTPException(409, { message: 'Only issued invoices can be cancelled.' })
  const { motivo, justificativa } = await parse(cancelRequestSchema, c.req)
  const payload = JSON.parse(row.payload) as { issuer: unknown }
  const result = await gatewayJson<GatewayCancel>(c.env, '/cancel', { issuer: payload.issuer, chave: row.chave, motivo, justificativa }, row.environment)
  if (result.ok) {
    await updateInvoice(c.env.DB, row.id, { status: 'cancelled', cancelled_at: new Date().toISOString(), cancel_reason: justificativa })
    return c.json(toInvoice((await getInvoiceRow(c.env.DB, row.id))!))
  }
  if (result.ambiguo) {
    throw new HTTPException(504, { message: 'SEFIN did not answer: the cancellation may have gone through. Check the note before trying again.' })
  }
  const detail = result.erros?.map((e) => `[${e.codigo}] ${e.descricao}`).join('; ') || result.erro_msg || 'Cancellation refused.'
  throw new HTTPException(422, { message: detail })
})

app.get('/invoices/:id/xml', async (c) => {
  const row = await getInvoiceRow(c.env.DB, c.req.param('id'))
  if (!row?.xml) throw new HTTPException(404, { message: 'No XML for this invoice.' })
  return c.body(row.xml, 200, {
    'content-type': 'application/xml; charset=utf-8',
    'content-disposition': `attachment; filename="NFSe-${row.n_nfse ?? row.id}.xml"`,
  })
})

app.get('/invoices/:id/pdf', async (c) => {
  const row = await getInvoiceRow(c.env.DB, c.req.param('id'))
  if (!row?.xml) throw new HTTPException(404, { message: 'No XML for this invoice.' })
  const pdf = await gatewayPdf(c.env, row.xml)
  return c.body(pdf, 200, {
    'content-type': 'application/pdf',
    'content-disposition': `inline; filename="NFSe-${row.n_nfse ?? row.id}.pdf"`,
  })
})

app.all('*', () => {
  throw new HTTPException(404, { message: 'Not found.' })
})

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api' || pathname.startsWith('/api/')) return app.fetch(request, env, ctx)
    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>
