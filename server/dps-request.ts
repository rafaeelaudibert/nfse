import { CURRENCIES, DEFAULT_EXPORT, type Client, type Settings, type Template } from '../shared/schemas.ts'
import type { InvoiceRow } from './db.ts'
import type { DpsRequest } from './nfse/issuer.ts'

/** The DPS for an invoice row, with the current settings, template and client. */
export function dpsRequest(settings: Settings, template: Template, client: Client, row: InvoiceRow): DpsRequest {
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
        ? // An export priced in BRL declares the Real (790) and the BRL value itself in comExt.
          { ...(template.export ?? DEFAULT_EXPORT), currency: CURRENCIES[template.currency].bacen, foreignValue: row.value_foreign ?? row.value_brl }
        : null,
    ibscbs: s.ibscbs,
  }
}
