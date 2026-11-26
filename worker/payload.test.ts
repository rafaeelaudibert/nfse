import { describe, expect, it } from 'vitest'
import type { Client, Settings, Template } from '../shared/schemas'
import { buildPayload } from './payload'

const settings: Settings = {
  name: 'Test',
  cnpj: '11222333000181',
  municipio: '4314902',
  inscricaoMunicipal: '',
  regEspTrib: 0,
  serie: 1,
  firstDps: 1,
  exchangeRateType: 'compra',
}

const service: Template['service'] = {
  cTribNac: '010101',
  cTribMun: '',
  cNBS: '115022000',
  infoComplementares: '',
  tpRetISSQN: '1',
  piscofinsCst: '00',
  tpRetPisCofins: '0',
  totTrib: { mode: 'percent', federal: '11.33', estadual: '0', municipal: '2' },
  ibscbs: { cIndOp: '030101', cst: '000', cClassTrib: '000001', indFinal: '0' },
}

const base = { createdAt: '', updatedAt: '' }
const values = { serie: '1', nDps: 7, competencia: '2026-11-26', description: 'x', valueBrl: '5827.30', valueForeign: '1000.00' }

describe('buildPayload', () => {
  it('builds a domestic Lucro Presumido note', () => {
    const client: Client = { ...base, id: 'c', kind: 'br', name: 'Cliente', document: '11222333000181', email: '', inscricaoMunicipal: '' }
    const t: Template = { ...base, id: 't', name: 't', clientId: 'c', description: 'x', currency: 'BRL', amount: '100', service, export: null }
    const p = buildPayload(settings, t, client, { ...values, valueForeign: null })
    expect(p.issuer.regime).toEqual({ opSimpNac: 1, regEspTrib: 0 })
    expect(p.service.tributos).toEqual({
      tpRetISSQN: '1',
      piscofins_cst: '00',
      tpRetPisCofins: '0',
      pTotTrib: { pTotTribFed: '11.33', pTotTribEst: '0', pTotTribMun: '2' },
    })
    expect(p.service.ibscbs).toEqual({ cIndOp: '030101', CST: '000', cClassTrib: '000001', indFinal: '0' })
    expect(p.note.tomador).toEqual({ cpf_cnpj: '11222333000181', nome: 'Cliente' })
    expect(p.note.comercio_exterior).toBeNull()
  })

  it('builds an export note with comExt in the foreign currency', () => {
    const client: Client = {
      ...base,
      id: 'c',
      kind: 'foreign',
      name: 'Acme',
      nif: '',
      noNifReason: '2',
      email: '',
      address: { country: 'US', postalCode: '94105', city: 'SF', region: 'CA', street: 'Market', number: '1', complement: '', district: '' },
    }
    const t: Template = {
      ...base,
      id: 't',
      name: 't',
      clientId: 'c',
      description: 'x',
      currency: 'USD',
      amount: '1000',
      service: { ...service, totTrib: { mode: 'none' } },
      export: { mode: '1', relationship: '0', resultCountry: '' },
    }
    const p = buildPayload(settings, t, client, values)
    expect(p.note.tomador).toMatchObject({ motivo_sem_nif: '2', nome: 'Acme', endereco: { pais: 'US', bairro: 'SF' } })
    expect(p.note.comercio_exterior).toEqual({
      exportacao: true,
      modo_prestacao: '1',
      vinculo: '0',
      moeda: '220',
      valor_moeda: '1000.00',
      pais_resultado: 'US',
    })
    expect(p.service.tributos).toMatchObject({ indTotTrib: '0' })
    expect(p.note.valor).toBe('5827.30')
  })
})
