import { describe, expect, it } from 'vitest'
import type { Client, Settings, Template } from '../shared/schemas.ts'
import type { InvoiceRow } from './db.ts'
import { dpsRequest } from './dps-request.ts'
import { buildDps } from './nfse/dps.ts'

const settings: Settings = { name: 'T', cnpj: '11222333000181', municipio: '4314902', inscricaoMunicipal: '', regEspTrib: 0, serie: 1, firstDps: 1, exchangeRateType: 'compra' }
const client: Client = {
  id: 'c',
  createdAt: '',
  updatedAt: '',
  kind: 'foreign',
  name: 'Acme',
  nif: '12-3456789',
  noNifReason: '',
  email: '',
  address: { country: 'US', postalCode: '94105', city: 'SF', region: 'CA', street: 'Market', number: '1', complement: '', district: '' },
}
const template = (currency: Template['currency']): Template => ({
  id: 't',
  createdAt: '',
  updatedAt: '',
  name: 't',
  clientId: 'c',
  description: 'd',
  currency,
  amount: '1000',
  export: null,
  service: {
    cTribNac: '010101',
    cTribMun: '',
    cNBS: '115022000',
    infoComplementares: '',
    tpRetISSQN: '1',
    piscofinsCst: '08',
    tpRetPisCofins: '0',
    totTrib: { mode: 'none' },
    ibscbs: { cIndOp: '100301', cst: '410', cClassTrib: '410027', indFinal: '0' },
  },
})
const row = (currency: Template['currency'], valueForeign: string | null) =>
  ({ environment: 'homologacao', serie: '1', n_dps: 3, competencia: '2026-11-26', description: 'd', value_brl: '5827.30', value_foreign: valueForeign, currency }) as InvoiceRow

const comExt = (t: Template, r: InvoiceRow) => {
  const { xml } = buildDps({ ...dpsRequest(settings, t, client, r), layout: '20261020', dhEmi: '2026-11-26T10:00:00-03:00', verAplic: 'x' })
  return { comExt: /<comExt>.*<\/comExt>/.exec(xml)?.[0], tribMun: /<tribMun>.*<\/tribMun>/.exec(xml)?.[0] }
}

describe('export invoices', () => {
  it('declares the foreign currency and its value', () => {
    const { comExt: c } = comExt(template('USD'), row('USD', '1000.00'))
    expect(c).toContain('<tpMoeda>220</tpMoeda><vServMoeda>1000.00</vServMoeda>')
  })

  it('priced in BRL: Real (790) and the BRL value, still an export', () => {
    const { comExt: c, tribMun } = comExt(template('BRL'), row('BRL', null))
    expect(c).toContain('<tpMoeda>790</tpMoeda><vServMoeda>5827.30</vServMoeda>')
    expect(tribMun).toBe('<tribMun><tribISSQN>3</tribISSQN><cPaisResult>US</cPaisResult><tpRetISSQN>1</tpRetISSQN></tribMun>')
  })
})
