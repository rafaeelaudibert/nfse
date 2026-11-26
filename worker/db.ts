import type { Client, ClientData, Currency, Environment, Invoice, InvoiceStatus, Settings, Template, TemplateData } from '../shared/schemas'

const now = () => new Date().toISOString()

// ── settings ──────────────────────────────────────────────────────────────────────────────────

export async function getSettings(db: D1Database): Promise<Settings | null> {
  const row = await db.prepare('SELECT data FROM settings WHERE id = 1').first<{ data: string }>()
  return row ? (JSON.parse(row.data) as Settings) : null
}

export async function saveSettings(db: D1Database, data: Settings): Promise<void> {
  await db
    .prepare('INSERT INTO settings (id, data, updated_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET data = ?1, updated_at = ?2')
    .bind(JSON.stringify(data), now())
    .run()
}

// ── clients ───────────────────────────────────────────────────────────────────────────────────

interface ClientRow {
  id: string
  data: string
  created_at: string
  updated_at: string
}

const toClient = (r: ClientRow): Client => ({ ...(JSON.parse(r.data) as ClientData), id: r.id, createdAt: r.created_at, updatedAt: r.updated_at })

export async function listClients(db: D1Database): Promise<Client[]> {
  const { results } = await db.prepare('SELECT * FROM clients WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE').all<ClientRow>()
  return results.map(toClient)
}

export async function getClient(db: D1Database, id: string): Promise<Client | null> {
  const row = await db.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first<ClientRow>()
  return row ? toClient(row) : null
}

export async function upsertClient(db: D1Database, id: string, data: ClientData): Promise<Client> {
  const ts = now()
  await db
    .prepare(
      `INSERT INTO clients (id, name, kind, data, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
       ON CONFLICT(id) DO UPDATE SET name = ?2, kind = ?3, data = ?4, updated_at = ?5`,
    )
    .bind(id, data.name, data.kind, JSON.stringify(data), ts)
    .run()
  return (await getClient(db, id))!
}

export async function archiveClient(db: D1Database, id: string): Promise<void> {
  await db.prepare('UPDATE clients SET archived_at = ? WHERE id = ?').bind(now(), id).run()
}

// ── templates ─────────────────────────────────────────────────────────────────────────────────

interface TemplateRow {
  id: string
  data: string
  created_at: string
  updated_at: string
}

const toTemplate = (r: TemplateRow): Template => ({ ...(JSON.parse(r.data) as TemplateData), id: r.id, createdAt: r.created_at, updatedAt: r.updated_at })

export async function listTemplates(db: D1Database): Promise<Template[]> {
  const { results } = await db.prepare('SELECT * FROM templates WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE').all<TemplateRow>()
  return results.map(toTemplate)
}

export async function getTemplate(db: D1Database, id: string): Promise<Template | null> {
  const row = await db.prepare('SELECT * FROM templates WHERE id = ?').bind(id).first<TemplateRow>()
  return row ? toTemplate(row) : null
}

export async function upsertTemplate(db: D1Database, id: string, data: TemplateData): Promise<Template> {
  const ts = now()
  await db
    .prepare(
      `INSERT INTO templates (id, name, client_id, data, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
       ON CONFLICT(id) DO UPDATE SET name = ?2, client_id = ?3, data = ?4, updated_at = ?5`,
    )
    .bind(id, data.name, data.clientId, JSON.stringify(data), ts)
    .run()
  return (await getTemplate(db, id))!
}

export async function archiveTemplate(db: D1Database, id: string): Promise<void> {
  await db.prepare('UPDATE templates SET archived_at = ? WHERE id = ?').bind(now(), id).run()
}

// ── counters ──────────────────────────────────────────────────────────────────────────────────

/** Hands out the next nDPS for the environment/series atomically. */
export async function nextDps(db: D1Database, environment: Environment, serie: string, first: number): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO counters (environment, serie, next) VALUES (?1, ?2, ?3 + 1)
       ON CONFLICT(environment, serie) DO UPDATE SET next = next + 1
       RETURNING next - 1 AS n`,
    )
    .bind(environment, serie, first)
    .first<{ n: number }>()
  return row!.n
}

// ── invoices ──────────────────────────────────────────────────────────────────────────────────

export interface InvoiceRow {
  id: string
  environment: Environment
  template_id: string | null
  template_name?: string | null
  client_id: string | null
  client_name: string
  serie: string
  n_dps: number
  status: InvoiceStatus
  competencia: string
  description: string
  value_brl: string
  currency: Currency
  value_foreign: string | null
  exchange_rate: string | null
  exchange_rate_date: string | null
  payload: string
  chave: string | null
  n_nfse: string | null
  id_dps: string | null
  xml: string | null
  errors: string
  alerts: string
  created_by: string | null
  created_at: string
  issued_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
}

export const toInvoice = (r: InvoiceRow): Invoice => ({
  id: r.id,
  environment: r.environment,
  templateId: r.template_id,
  templateName: r.template_name ?? null,
  clientId: r.client_id,
  clientName: r.client_name,
  serie: r.serie,
  nDps: r.n_dps,
  status: r.status,
  competencia: r.competencia,
  description: r.description,
  valueBrl: r.value_brl,
  currency: r.currency,
  valueForeign: r.value_foreign,
  exchangeRate: r.exchange_rate,
  exchangeRateDate: r.exchange_rate_date,
  chave: r.chave,
  nNfse: r.n_nfse,
  errors: JSON.parse(r.errors || '[]'),
  alerts: JSON.parse(r.alerts || '[]'),
  hasXml: Boolean(r.xml),
  createdBy: r.created_by,
  createdAt: r.created_at,
  issuedAt: r.issued_at,
  cancelledAt: r.cancelled_at,
  cancelReason: r.cancel_reason,
})

const SELECT_INVOICE = `SELECT i.*, t.name AS template_name FROM invoices i LEFT JOIN templates t ON t.id = i.template_id`

export async function getInvoiceRow(db: D1Database, id: string): Promise<InvoiceRow | null> {
  return db.prepare(`${SELECT_INVOICE} WHERE i.id = ?`).bind(id).first<InvoiceRow>()
}

export async function listInvoices(
  db: D1Database,
  opts: { environment: Environment; templateId?: string; status?: string; limit: number; before?: string },
): Promise<Invoice[]> {
  const where = ['i.environment = ?']
  const binds: unknown[] = [opts.environment]
  if (opts.templateId) {
    where.push('i.template_id = ?')
    binds.push(opts.templateId)
  }
  if (opts.status) {
    where.push('i.status = ?')
    binds.push(opts.status)
  }
  if (opts.before) {
    where.push('i.created_at < ?')
    binds.push(opts.before)
  }
  const { results } = await db
    .prepare(`${SELECT_INVOICE} WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC LIMIT ?`)
    .bind(...binds, opts.limit)
    .all<InvoiceRow>()
  return results.map(toInvoice)
}

export async function insertInvoice(db: D1Database, row: Omit<InvoiceRow, 'chave' | 'n_nfse' | 'id_dps' | 'xml' | 'issued_at' | 'cancelled_at' | 'cancel_reason' | 'template_name'>): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO invoices (id, environment, template_id, client_id, client_name, serie, n_dps, status, competencia,
        description, value_brl, currency, value_foreign, exchange_rate, exchange_rate_date, payload, errors, alerts, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.environment,
      row.template_id,
      row.client_id,
      row.client_name,
      row.serie,
      row.n_dps,
      row.status,
      row.competencia,
      row.description,
      row.value_brl,
      row.currency,
      row.value_foreign,
      row.exchange_rate,
      row.exchange_rate_date,
      row.payload,
      row.errors,
      row.alerts,
      row.created_by,
      row.created_at,
    )
    .run()
  return res.meta.changes > 0
}

export async function updateInvoice(db: D1Database, id: string, fields: Partial<InvoiceRow>): Promise<void> {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined)
  if (!entries.length) return
  await db
    .prepare(`UPDATE invoices SET ${entries.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .bind(...entries.map(([, v]) => v), id)
    .run()
}
