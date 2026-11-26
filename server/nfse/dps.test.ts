import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadCertificate } from './certificate.ts'
import type { Layout } from './constants.ts'
import { buildDps, type DpsInput, type Tomador } from './dps.ts'
import { buildCancelEvent } from './event.ts'
import { signDocument } from './sign.ts'

// Produced by PyNFSeNacional 1.9.0 from scripts/reference/cases.json (see generate.py there).
const reference = JSON.parse(readFileSync(new URL('./fixtures/reference.json', import.meta.url), 'utf8'))
const spec = JSON.parse(readFileSync(new URL('../../scripts/reference/cases.json', import.meta.url), 'utf8'))
const cert = loadCertificate(readFileSync(new URL('./fixtures/modern.pfx', import.meta.url)), 'test')

/* eslint-disable @typescript-eslint/no-explicit-any */
function tomador(t: any): Tomador {
  if (t.cpf_cnpj) {
    const e = t.endereco
    return {
      kind: 'br',
      document: t.cpf_cnpj,
      name: t.nome,
      email: t.email ?? '',
      inscricaoMunicipal: t.im ?? '',
      address: e ? { municipio: e.codigo_municipio, cep: e.cep, street: e.logradouro, number: e.numero, complement: e.complemento, district: e.bairro } : null,
    }
  }
  const e = t.endereco
  return {
    kind: 'foreign',
    nif: t.nif ?? '',
    noNifReason: t.motivo_sem_nif ?? '',
    name: t.nome,
    email: t.email ?? '',
    address: { country: e.pais, postalCode: e.codigo_postal, city: e.cidade, region: e.estado, street: e.logradouro, number: e.numero, complement: e.complemento, district: e.bairro },
  }
}

function input(c: any, layout: Layout): DpsInput {
  const t = c.service.tributos
  const ce = c.note.comercio_exterior
  return {
    environment: 'homologacao',
    layout,
    dhEmi: spec.base.dh_emi,
    dCompet: spec.base.d_comp,
    verAplic: spec.base.ver_aplic,
    serie: c.note.serie,
    nDps: c.note.numero,
    issuer: { cnpj: c.issuer.cnpj, municipio: c.issuer.municipio, inscricaoMunicipal: c.issuer.inscricao_municipal ?? '', regEspTrib: c.issuer.regime.regEspTrib },
    tomador: tomador(c.note.tomador),
    service: { cTribNac: c.service.cTribNac, cTribMun: c.service.cTribMun, cNBS: c.service.cNBS, description: c.note.descricao, infoComplementares: c.service.info_complementares },
    value: c.note.valor,
    taxes: {
      tpRetISSQN: t.tpRetISSQN,
      piscofinsCst: t.piscofins_cst,
      tpRetPisCofins: t.tpRetPisCofins ?? '',
      totTrib: t.pTotTrib ? { federal: t.pTotTrib.pTotTribFed, estadual: t.pTotTrib.pTotTribEst, municipal: t.pTotTrib.pTotTribMun } : null,
    },
    export: ce
      ? { mode: ce.modo_prestacao, relationship: ce.vinculo, currency: ce.moeda, foreignValue: ce.valor_moeda, resultCountry: ce.pais_resultado }
      : null,
    ibscbs: { cIndOp: c.service.ibscbs.cIndOp, cst: c.service.ibscbs.CST, cClassTrib: c.service.ibscbs.cClassTrib, indFinal: c.service.ibscbs.indFinal ?? '' },
  }
}

describe('DPS parity with PyNFSeNacional', () => {
  for (const [name, c] of Object.entries<any>(spec.cases)) {
    for (const layout of ['20260209', '20261020'] as const) {
      it(`${name} · ${layout}`, () => {
        const expected = reference.dps[name][layout]
        const { inf, root, xml } = buildDps(input(c, layout))
        expect(xml).toBe(expected.unsigned)
        expect(signDocument(root, inf, cert.key, cert.certDer)).toBe(expected.signed)
      })
    }
  }
})

describe('cancellation event parity', () => {
  for (const environment of ['homologacao', 'producao'] as const) {
    it(environment, () => {
      const c = spec.cancel
      const { inf, root } = buildCancelEvent({
        environment,
        chave: c.chave,
        author: c.autor,
        reason: c.motivo,
        justification: c.justificativa,
        dhEvento: c.dh_evento,
        verAplic: spec.base.ver_aplic,
      })
      expect(signDocument(root, inf, cert.key, cert.certDer)).toBe(reference.cancel[environment].signed)
    })
  }
})

describe('certificate', () => {
  it('reads modern and legacy .pfx files', () => {
    for (const file of ['modern.pfx', 'legacy.pfx']) {
      const c = loadCertificate(readFileSync(new URL(`./fixtures/${file}`, import.meta.url)), 'test')
      expect(c.cnpj).toBe('11222333000181')
      expect(c.key.asymmetricKeyType).toBe('rsa')
      expect(c.certDer.equals(cert.certDer)).toBe(true)
    }
  })
  it('rejects a wrong password', () => {
    expect(() => loadCertificate(readFileSync(new URL('./fixtures/modern.pfx', import.meta.url)), 'nope')).toThrow(/password/)
  })
})
