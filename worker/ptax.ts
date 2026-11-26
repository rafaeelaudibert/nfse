import { HTTPException } from 'hono/http-exception'
import type { Currency, ExchangeRate } from '../shared/schemas'

const OLINDA = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata'

const mdY = (iso: string) => {
  const [y, m, d] = iso.split('-')
  return `${m}-${d}-${y}`
}

const shiftDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

interface PtaxQuote {
  cotacaoCompra: number
  cotacaoVenda: number
  dataHoraCotacao: string
  tipoBoletim: string
}

/**
 * PTAX closing rate of the last business day *before* `date` (the usual convention for invoicing
 * in foreign currency; confirm with your accountant). Source: Banco Central do Brasil.
 */
export async function ptax(currency: Exclude<Currency, 'BRL'>, date: string, type: 'compra' | 'venda'): Promise<ExchangeRate> {
  const start = shiftDays(date, -10)
  const end = shiftDays(date, -1)
  const url =
    `${OLINDA}/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
    `?@moeda='${currency}'&@dataInicial='${mdY(start)}'&@dataFinalCotacao='${mdY(end)}'` +
    `&$format=json&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao,tipoBoletim`
  const res = await fetch(url, { headers: { accept: 'application/json' }, cf: { cacheTtl: 3600, cacheEverything: true } })
  if (!res.ok) throw new HTTPException(502, { message: `Banco Central PTAX API returned HTTP ${res.status}` })
  const { value } = (await res.json()) as { value: PtaxQuote[] }
  const closing = value.filter((q) => q.tipoBoletim === 'Fechamento').sort((a, b) => a.dataHoraCotacao.localeCompare(b.dataHoraCotacao))
  const last = closing.at(-1)
  if (!last) throw new HTTPException(502, { message: `No PTAX closing rate for ${currency} before ${date}` })
  const rate = type === 'compra' ? last.cotacaoCompra : last.cotacaoVenda
  return { currency, type, rate: rate.toFixed(4), date: last.dataHoraCotacao.slice(0, 10), quotedAt: last.dataHoraCotacao }
}
