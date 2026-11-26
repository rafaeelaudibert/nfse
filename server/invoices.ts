import { renderDescription } from '../shared/description.ts'
import { convertToBrl, toFixed2 } from '../shared/money.ts'
import { CURRENCIES, DEFAULT_EXPORT, type CancelRequest, type Client, type Invoice, type IssueRequestData, type Settings, type Template } from '../shared/schemas.ts'
import { config } from './config.ts'
import { clients, getInvoiceRow, getLayout, insertInvoice, nextDps, now, setLayout, templates, toInvoice, updateInvoice, type InvoiceRow } from './db.ts'
import { found, HttpError, requireSettings } from './http-error.ts'
import { todayInBrazil } from './nfse/clock.ts'
import { cancel, emit, type DpsRequest } from './nfse/issuer.ts'
import { sefin } from './sefin-session.ts'

/** The DPS for an invoice row, with the current settings, template and client. */
function dpsRequest(settings: Settings, template: Template, client: Client, row: InvoiceRow): DpsRequest {
  const s = template.service
  return {
    environment: row.environment,
    serie: row.serie,
    nDps: row.n_dps,
    dCompet: row.competencia,
    issuer: { cnpj: settings.cnpj, municipio: settings.municipio, inscricaoMunicipal: settings.inscricaoMunicipal, regEspTrib: settings.regEspTrib },
    tomador:
      client.kind === 'br'
        ? { ...client, kind: 'br' }
        : { ...client, kind: 'foreign', address: { ...client.address, district: client.address.district || client.address.city } },
    service: { cTribNac: s.cTribNac, cTribMun: s.cTribMun, cNBS: s.cNBS, description: row.description, infoComplementares: s.infoComplementares },
    value: row.value_brl,
    taxes: {
      tpRetISSQN: s.tpRetISSQN,
      piscofinsCst: s.piscofinsCst,
      tpRetPisCofins: s.tpRetPisCofins,
      totTrib: s.totTrib.mode === 'percent' ? s.totTrib : null,
    },
    export:
      client.kind === 'foreign'
        ? { ...(template.export ?? DEFAULT_EXPORT), currency: CURRENCIES[template.currency].bacen ?? '', foreignValue: row.value_foreign ?? '' }
        : null,
    ibscbs: s.ibscbs,
  }
}

/**
 * Fiscal rules that span records (each record's own format is checked by its schema). Port of
 * the relevant checks of PyNFSeNacional's `validar*` functions.
 */
function fiscalProblems(settings: Settings, template: Template, client: Client): string[] {
  const p: string[] = []
  const s = template.service
  if (client.kind === 'br') {
    if (s.tpRetISSQN === '2' && !client.address) p.push('E0237: ISS withheld by the client requires the client’s full address.')
  } else {
    // Checked at issue time too: the client's kind may have changed after the template was saved.
    if (template.currency === 'BRL') p.push('Export invoices need a foreign currency in the template.')
    if (s.tpRetISSQN !== '1') p.push('E0580: exports have no ISS withholding.')
  }
  if (s.tpRetISSQN === '2' && settings.regEspTrib !== 0) p.push('E0588: issuers with a special ISS regime are not subject to withholding.')
  if (!['00', '08', '09'].includes(s.piscofinsCst) && !s.tpRetPisCofins) p.push(`E0698: PIS/COFINS CST ${s.piscofinsCst} requires the withholding type.`)
  return p
}

function loadContext(templateId: string) {
  const settings = requireSettings()
  const template = found(templates.get(templateId), 'Template')
  return { settings, template, client: found(clients.get(template.clientId), 'Client') }
}

export async function issueInvoice(req: IssueRequestData): Promise<Invoice> {
  const existing = getInvoiceRow(req.requestId)
  if (existing) return toInvoice(existing)

  const { settings, template, client } = loadContext(req.templateId)
  const problems = fiscalProblems(settings, template, client)
  if (problems.length) throw new HttpError(400, problems.join(' '))
  if (req.competencia > todayInBrazil()) throw new HttpError(400, 'The competência date cannot be in the future.')

  const amount = req.amount ?? template.amount
  let valueBrl = toFixed2(amount)
  let valueForeign: string | null = null
  if (template.currency !== 'BRL') {
    if (!req.exchangeRate) throw new HttpError(400, 'An exchange rate is required for foreign-currency invoices.')
    valueForeign = toFixed2(amount)
    valueBrl = convertToBrl(amount, req.exchangeRate)
  }
  if (Number(valueBrl) <= 0) throw new HttpError(400, 'The amount must be greater than zero.')

  const description = renderDescription(req.description ?? template.description, {
    competencia: req.competencia,
    currency: template.currency,
    amount,
    exchangeRate: req.exchangeRate,
  })
  if (description.length > 2000) throw new HttpError(400, 'The description exceeds 2000 characters.')

  const serie = String(settings.serie)
  const inserted = insertInvoice({
    id: req.requestId,
    environment: config.environment,
    template_id: template.id,
    client_id: client.id,
    client_name: client.name,
    serie,
    n_dps: nextDps(config.environment, serie, settings.firstDps),
    status: 'pending',
    competencia: req.competencia,
    description,
    value_brl: valueBrl,
    currency: template.currency,
    value_foreign: valueForeign,
    exchange_rate: req.exchangeRate ?? null,
    exchange_rate_date: req.exchangeRateDate ?? null,
    created_at: now(),
  })
  if (!inserted) return toInvoice(getInvoiceRow(req.requestId)!)
  return sendInvoice(req.requestId)
}

/**
 * Sends (or re-sends) the invoice's DPS with the current settings/template/client, keeping its own
 * values and nDPS. Safe to repeat: SEFIN is asked first whether this nDPS already became a note.
 */
export async function sendInvoice(id: string): Promise<Invoice> {
  const row = found(getInvoiceRow(id), 'Invoice')
  if (row.status === 'issued' || row.status === 'cancelled') throw new HttpError(409, `Invoice is already ${row.status}.`)
  if (!row.template_id) throw new HttpError(409, 'The template of this invoice no longer exists.')

  const { settings, template, client } = loadContext(row.template_id)
  let update: Partial<InvoiceRow>
  try {
    const { client: sefinClient, certificate } = sefin()
    const r = await emit(sefinClient, certificate, dpsRequest(settings, template, client, row), getLayout(row.environment))
    setLayout(row.environment, r.layout)
    const messages = { errors: JSON.stringify(r.errors), alerts: JSON.stringify(r.alerts) }
    update =
      r.status === 'rejected'
        ? { status: 'rejected', ...messages }
        : { status: 'issued', chave: r.chave, n_nfse: r.nNfse, xml: r.xml, issued_at: now(), ...messages }
  } catch (e) {
    // The request may or may not have reached SEFIN: retrying is safe (see emit).
    update = { status: 'error', errors: JSON.stringify([{ message: e instanceof Error ? e.message : String(e) }]) }
  }
  updateInvoice(id, update)
  return toInvoice(getInvoiceRow(id)!)
}

export async function cancelInvoice(id: string, { motivo, justificativa }: CancelRequest): Promise<Invoice> {
  const row = found(getInvoiceRow(id), 'Invoice')
  if (row.status !== 'issued' || !row.chave) throw new HttpError(409, 'Only issued invoices can be cancelled.')
  const { client, certificate } = sefin()
  const r = await cancel(client, certificate, {
    environment: row.environment,
    chave: row.chave,
    author: requireSettings().cnpj,
    reason: Number(motivo) as 1 | 2 | 9,
    justification: justificativa,
  })
  if (r.outcome === 'registered') {
    updateInvoice(id, { status: 'cancelled', cancelled_at: now(), cancel_reason: justificativa })
    return toInvoice(getInvoiceRow(id)!)
  }
  if (r.outcome === 'ambiguous') throw new HttpError(504, `${r.message ?? 'No answer from SEFIN.'} The cancellation may have gone through: check the note before trying again.`)
  throw new HttpError(422, r.message ?? 'Cancellation refused.')
}
