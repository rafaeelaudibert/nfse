/**
 * Placeholders for template descriptions. Rendered from the competência date (the month the
 * service refers to), so "Serviços de {{mes}}/{{ano}}" stays right when you issue on the 1st.
 */

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const pad = (n: number) => String(n).padStart(2, '0')

export interface DescriptionContext {
  /** YYYY-MM-DD */
  competencia: string
  currency?: string
  amount?: string
  exchangeRate?: string
}

export const PLACEHOLDERS: { key: string; help: string }[] = [
  { key: 'mes', help: 'month in Portuguese (novembro)' },
  { key: 'Mes', help: 'capitalized (Novembro)' },
  { key: 'month', help: 'month in English (November)' },
  { key: 'ano', help: 'year (2026)' },
  { key: 'mes_num', help: 'month number (11)' },
  { key: 'competencia', help: 'MM/AAAA (11/2026)' },
  { key: 'mes_anterior', help: 'previous month (outubro)' },
  { key: 'Mes_anterior', help: 'previous month, capitalized' },
  { key: 'prev_month', help: 'previous month in English' },
  { key: 'ano_mes_anterior', help: "previous month's year" },
  { key: 'data', help: 'competência date (DD/MM/AAAA)' },
  { key: 'valor_moeda', help: 'amount in the foreign currency (USD 1,000.00)' },
  { key: 'cambio', help: 'exchange rate used (5.8273)' },
]

export function placeholderValues(ctx: DescriptionContext): Record<string, string> {
  const [y, m, d] = ctx.competencia.split('-').map(Number)
  const prevM = m === 1 ? 12 : m - 1
  const prevY = m === 1 ? y - 1 : y
  const values: Record<string, string> = {
    mes: MESES[m - 1],
    Mes: cap(MESES[m - 1]),
    month: MONTHS[m - 1],
    ano: String(y),
    mes_num: pad(m),
    competencia: `${pad(m)}/${y}`,
    mes_anterior: MESES[prevM - 1],
    Mes_anterior: cap(MESES[prevM - 1]),
    prev_month: MONTHS[prevM - 1],
    ano_mes_anterior: String(prevY),
    data: `${pad(d)}/${pad(m)}/${y}`,
    valor_moeda: '',
    cambio: ctx.exchangeRate ?? '',
  }
  if (ctx.currency && ctx.amount && ctx.currency !== 'BRL') {
    const n = Number(ctx.amount)
    values.valor_moeda = `${ctx.currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
  return values
}

/** Replaces {{key}} placeholders; unknown keys are left untouched so typos are visible. */
export function renderDescription(template: string, ctx: DescriptionContext): string {
  const values = placeholderValues(ctx)
  return template.replace(/\{\{\s*([A-Za-z_]+)\s*\}\}/g, (match, key: string) => (key in values ? values[key] : match))
}
