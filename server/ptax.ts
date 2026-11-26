import type { Currency, ExchangeRate } from '../shared/schemas.ts'
import { HttpError } from './http-error.ts'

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

interface Quote {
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
  const url =
    `${OLINDA}/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
    `?@moeda='${currency}'&@dataInicial='${mdY(shiftDays(date, -10))}'&@dataFinalCotacao='${mdY(shiftDays(date, -1))}'` +
    `&$format=json&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao,tipoBoletim`
  const res = await fetch(url, { headers: { accept: 'application/json' } }).catch((e: Error) => {
    throw new HttpError(502, `Banco Central PTAX API unreachable: ${e.message}`)
  })
  if (!res.ok) throw new HttpError(502, `Banco Central PTAX API returned HTTP ${res.status}`)
  const { value } = (await res.json()) as { value: Quote[] }
  const last = value
    .filter((q) => q.tipoBoletim === 'Fechamento')
    .sort((a, b) => a.dataHoraCotacao.localeCompare(b.dataHoraCotacao))
    .at(-1)
  if (!last) throw new HttpError(502, `No PTAX closing rate for ${currency} before ${date}`)
  const rate = type === 'compra' ? last.cotacaoCompra : last.cotacaoVenda
  return { currency, type, rate: rate.toFixed(4), date: last.dataHoraCotacao.slice(0, 10), quotedAt: last.dataHoraCotacao }
}
