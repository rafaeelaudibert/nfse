import type { z } from 'zod'
import { digits } from '../shared/documents.ts'
import { cancelRequestSchema, clientSchema, CURRENCIES, isoDate, issueRequestSchema, settingsSchema, templateSchema, type CertificateStatus, type Currency, type Status } from '../shared/schemas.ts'
import { config } from './config.ts'
import { clients, getInvoiceRow, getSettings, listInvoices, saveSettings, templates, toInvoice } from './db.ts'
import { found, HttpError, requireSettings } from './http-error.ts'
import { cancelInvoice, issueInvoice, sendInvoice } from './invoices.ts'
import { todayInBrazil } from './nfse/clock.ts'
import { ptax } from './ptax.ts'
import { sefin } from './sefin-session.ts'

export interface Ctx {
  params: Record<string, string>
  query: URLSearchParams
  body: () => Promise<unknown>
}

type Handler = (ctx: Ctx) => unknown

export const json = (data: unknown, status = 200) => Response.json(data, { status })

async function parse<S extends z.ZodType>(schema: S, ctx: Ctx): Promise<z.infer<S>> {
  const result = schema.safeParse(await ctx.body())
  if (!result.success) throw new HttpError(400, result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '))
  return result.data
}

/** Early feedback when saving; the same rule is enforced again when issuing. */
function templateData(data: z.infer<typeof templateSchema>) {
  const client = found(clients.get(data.clientId), 'Client')
  if (client.kind === 'foreign' && data.currency === 'BRL') throw new HttpError(400, 'Invoices for foreign clients (exports) need a foreign currency.')
  return data
}

const invoiceStatus = (status: string) => (status === 'issued' ? 200 : status === 'rejected' ? 422 : 202)

export const routes: Record<string, Handler> = {
  'GET /api/status': (): Status => ({ environment: config.environment, settingsComplete: getSettings() !== null }),

  'GET /api/certificate': (): CertificateStatus => {
    try {
      const { certificate: c } = sefin()
      const settings = getSettings()
      return { ok: true, holder: c.holder, cnpj: c.cnpj, notAfter: c.notAfter.toISOString(), matchesIssuer: settings ? c.cnpj === settings.cnpj : null }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  },

  'GET /api/settings': () => getSettings(),
  'PUT /api/settings': async (ctx) => {
    const data = await parse(settingsSchema, ctx)
    saveSettings(data)
    return data
  },

  'GET /api/convenio': async () => ({ convenio: await sefin().client.convenio(requireSettings().municipio) }),

  'GET /api/aliquota': async ({ query }) => {
    const settings = requireSettings()
    const cTribNac = digits(query.get('cTribNac'))
    const cTribMun = digits(query.get('cTribMun')) || '000'
    if (cTribNac.length !== 6 || cTribMun.length !== 3) throw new HttpError(400, 'cTribNac (6 digits) and cTribMun (3 digits) required.')
    const code = `${cTribNac.slice(0, 2)}.${cTribNac.slice(2, 4)}.${cTribNac.slice(4, 6)}.${cTribMun}`
    return { aliquotas: await sefin().client.rates(settings.municipio, code, query.get('competencia') || todayInBrazil()) }
  },

  'GET /api/exchange-rate': ({ query }) => {
    const currency = query.get('currency') as Currency
    if (!(currency in CURRENCIES) || currency === 'BRL') throw new HttpError(400, 'Unsupported currency.')
    const date = query.get('date') || todayInBrazil()
    if (!isoDate.safeParse(date).success) throw new HttpError(400, 'date must be YYYY-MM-DD.')
    return ptax(currency, date, getSettings()?.exchangeRateType ?? 'compra')
  },

  'GET /api/clients': () => clients.list(),
  'POST /api/clients': async (ctx) => json(clients.save(crypto.randomUUID(), await parse(clientSchema, ctx)), 201),
  'GET /api/clients/:id': ({ params }) => found(clients.get(params.id), 'Client'),
  'PUT /api/clients/:id': async (ctx) => {
    found(clients.get(ctx.params.id), 'Client')
    return clients.save(ctx.params.id, await parse(clientSchema, ctx))
  },
  'DELETE /api/clients/:id': ({ params }) => {
    clients.archive(params.id)
    return new Response(null, { status: 204 })
  },

  'GET /api/templates': () => templates.list(),
  'POST /api/templates': async (ctx) => json(templates.save(crypto.randomUUID(), templateData(await parse(templateSchema, ctx))), 201),
  'GET /api/templates/:id': ({ params }) => found(templates.get(params.id), 'Template'),
  'PUT /api/templates/:id': async (ctx) => {
    found(templates.get(ctx.params.id), 'Template')
    return templates.save(ctx.params.id, templateData(await parse(templateSchema, ctx)))
  },
  'DELETE /api/templates/:id': ({ params }) => {
    templates.archive(params.id)
    return new Response(null, { status: 204 })
  },

  'GET /api/invoices': ({ query }) =>
    listInvoices({
      environment: config.environment,
      templateId: query.get('templateId') ?? undefined,
      status: query.get('status') ?? undefined,
      limit: Math.min(Number(query.get('limit')) || 50, 200),
    }),
  'POST /api/invoices': async (ctx) => {
    const invoice = await issueInvoice(await parse(issueRequestSchema, ctx))
    return json(invoice, invoice.status === 'issued' ? 201 : invoiceStatus(invoice.status))
  },
  'GET /api/invoices/:id': ({ params }) => toInvoice(found(getInvoiceRow(params.id), 'Invoice')),
  'POST /api/invoices/:id/retry': async ({ params }) => {
    const invoice = await sendInvoice(params.id)
    return json(invoice, invoiceStatus(invoice.status))
  },
  'POST /api/invoices/:id/cancel': async (ctx) => cancelInvoice(ctx.params.id, await parse(cancelRequestSchema, ctx)),
  'GET /api/invoices/:id/xml': ({ params }) => {
    const row = getInvoiceRow(params.id)
    if (!row?.xml) throw new HttpError(404, 'No XML for this invoice.')
    return new Response(row.xml, {
      headers: { 'content-type': 'application/xml; charset=utf-8', 'content-disposition': `attachment; filename="NFSe-${row.n_nfse ?? row.id}.xml"` },
    })
  },
}
