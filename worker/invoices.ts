import { HTTPException } from 'hono/http-exception'
import { renderDescription } from '../shared/description'
import { convertToBrl, toFixed2 } from '../shared/money'
import type { Environment, Invoice, InvoiceError, IssueRequestData } from '../shared/schemas'
import { getClient, getInvoiceRow, getSettings, getTemplate, insertInvoice, nextDps, toInvoice, updateInvoice, type InvoiceRow } from './db'
import { GatewayError, gatewayJson, type GatewayNota } from './gateway'
import { buildPayload } from './payload'
import { environmentOf } from './types'

/** Today in Brasília (SEFIN's clock). */
export function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

async function loadContext(env: Env, templateId: string) {
  const settings = await getSettings(env.DB)
  if (!settings) throw new HTTPException(400, { message: 'Fill in the issuer settings first.' })
  const template = await getTemplate(env.DB, templateId)
  if (!template) throw new HTTPException(404, { message: 'Template not found.' })
  const client = await getClient(env.DB, template.clientId)
  if (!client) throw new HTTPException(404, { message: 'Client not found.' })
  if (client.kind === 'foreign' && template.currency === 'BRL') {
    throw new HTTPException(400, { message: 'Export invoices need a foreign currency in the template.' })
  }
  return { settings, template, client }
}

export async function issueInvoice(env: Env, user: string, req: IssueRequestData): Promise<Invoice> {
  const existing = await getInvoiceRow(env.DB, req.requestId)
  if (existing) return toInvoice(existing)

  const environment: Environment = environmentOf(env)
  const { settings, template, client } = await loadContext(env, req.templateId)

  const today = todayInBrazil()
  if (req.competencia > today) throw new HTTPException(400, { message: 'The competência date cannot be in the future.' })

  const amount = req.amount ?? template.amount
  let valueBrl: string
  let valueForeign: string | null = null
  let exchangeRate: string | null = null
  if (template.currency === 'BRL') {
    valueBrl = toFixed2(amount)
  } else {
    if (!req.exchangeRate) throw new HTTPException(400, { message: 'An exchange rate is required for foreign-currency invoices.' })
    exchangeRate = req.exchangeRate
    valueForeign = toFixed2(amount)
    valueBrl = convertToBrl(amount, exchangeRate)
  }
  if (Number(valueBrl) <= 0) throw new HTTPException(400, { message: 'The amount must be greater than zero.' })

  const description = renderDescription(req.description ?? template.description, {
    competencia: req.competencia,
    currency: template.currency,
    amount,
    exchangeRate: exchangeRate ?? undefined,
  })
  if (description.length > 2000) throw new HTTPException(400, { message: 'The description exceeds 2000 characters.' })

  const serie = String(settings.serie)
  const nDps = await nextDps(env.DB, environment, serie, settings.firstDps)
  const payload = buildPayload(settings, template, client, { serie, nDps, competencia: req.competencia, description, valueBrl, valueForeign })

  const inserted = await insertInvoice(env.DB, {
    id: req.requestId,
    environment,
    template_id: template.id,
    client_id: client.id,
    client_name: client.name,
    serie,
    n_dps: nDps,
    status: 'pending',
    competencia: req.competencia,
    description,
    value_brl: valueBrl,
    currency: template.currency,
    value_foreign: valueForeign,
    exchange_rate: exchangeRate,
    exchange_rate_date: req.exchangeRateDate ?? null,
    payload: JSON.stringify(payload),
    errors: '[]',
    alerts: '[]',
    created_by: user,
    created_at: new Date().toISOString(),
  })
  if (!inserted) return toInvoice((await getInvoiceRow(env.DB, req.requestId))!)

  return sendInvoice(env, req.requestId)
}

/**
 * Sends (or re-sends) the invoice's DPS. Safe to repeat: the gateway first asks SEFIN whether this
 * nDPS already exists and, if so, recovers the note instead of issuing a new one.
 */
export async function sendInvoice(env: Env, id: string, rebuild = false): Promise<Invoice> {
  const row = await getInvoiceRow(env.DB, id)
  if (!row) throw new HTTPException(404, { message: 'Invoice not found.' })
  if (row.status === 'issued' || row.status === 'cancelled') return toInvoice(row)

  let payload = JSON.parse(row.payload)
  if (rebuild && row.template_id) {
    // Retry after a rejection: pick up fixes made to the settings/template/client since, keeping
    // this invoice's own values and nDPS.
    const { settings, template, client } = await loadContext(env, row.template_id)
    payload = buildPayload(settings, template, client, {
      serie: row.serie,
      nDps: row.n_dps,
      competencia: row.competencia,
      description: row.description,
      valueBrl: row.value_brl,
      valueForeign: row.value_foreign,
    })
  }

  const update: Partial<InvoiceRow> = { payload: JSON.stringify(payload) }
  try {
    const nota = await gatewayJson<GatewayNota>(env, '/emit', payload, row.environment)
    if (nota.emitida) {
      Object.assign(update, {
        status: 'issued',
        chave: nota.chave_acesso,
        n_nfse: nota.numero_nfse,
        id_dps: nota.id_dps,
        xml: nota.nfse_xml,
        errors: '[]',
        alerts: JSON.stringify(nota.alertas ?? []),
        issued_at: new Date().toISOString(),
      } satisfies Partial<InvoiceRow>)
    } else {
      const errors: InvoiceError[] = nota.erros?.length ? nota.erros : [{ message: nota.erro_msg ?? 'Rejected by SEFIN' }]
      Object.assign(update, { status: 'rejected', id_dps: nota.id_dps, errors: JSON.stringify(errors), alerts: JSON.stringify(nota.alertas ?? []) })
    }
  } catch (e) {
    if (e instanceof HTTPException) throw e
    const message = e instanceof Error ? e.message : String(e)
    // 400 = the library's local validation refused the DPS before sending: nothing was issued.
    // Anything else is ambiguous (the request may have reached SEFIN); retrying is safe.
    const status = e instanceof GatewayError && e.status === 400 ? 'rejected' : 'error'
    Object.assign(update, { status, errors: JSON.stringify([{ message }]) })
  }
  await updateInvoice(env.DB, id, update)
  return toInvoice((await getInvoiceRow(env.DB, id))!)
}
