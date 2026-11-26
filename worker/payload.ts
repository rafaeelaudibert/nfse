// Maps the app's settings/templates/clients to the gateway's (PyNFSeNacional) input. Pure: no I/O.
import { CURRENCIES, type Client, type Settings, type Template } from '../shared/schemas'

export function issuerPayload(settings: Settings) {
  return {
    cnpj: settings.cnpj,
    name: settings.name,
    municipio: settings.municipio,
    inscricao_municipal: settings.inscricaoMunicipal || null,
    // Lucro Presumido / Real: "não optante" do Simples Nacional.
    regime: { opSimpNac: 1, regEspTrib: settings.regEspTrib },
  }
}

export function servicePayload(template: Template) {
  const s = template.service
  const tributos: Record<string, unknown> = {
    tpRetISSQN: s.tpRetISSQN,
    piscofins_cst: s.piscofinsCst,
  }
  if (s.tpRetPisCofins !== '') tributos.tpRetPisCofins = s.tpRetPisCofins
  if (s.totTrib.mode === 'percent') {
    tributos.pTotTrib = { pTotTribFed: s.totTrib.federal, pTotTribEst: s.totTrib.estadual, pTotTribMun: s.totTrib.municipal }
  } else {
    tributos.indTotTrib = '0'
  }
  return {
    cTribNac: s.cTribNac,
    cTribMun: s.cTribMun,
    cNBS: s.cNBS,
    info_complementares: s.infoComplementares,
    tributos,
    ibscbs: { cIndOp: s.ibscbs.cIndOp, CST: s.ibscbs.cst, cClassTrib: s.ibscbs.cClassTrib, indFinal: s.ibscbs.indFinal },
  }
}

export function tomadorPayload(client: Client) {
  if (client.kind === 'br') {
    return {
      cpf_cnpj: client.document,
      nome: client.name,
      ...(client.email ? { email: client.email } : {}),
      ...(client.inscricaoMunicipal ? { im: client.inscricaoMunicipal } : {}),
    }
  }
  const a = client.address
  return {
    ...(client.nif ? { nif: client.nif } : { motivo_sem_nif: client.noNifReason }),
    nome: client.name,
    ...(client.email ? { email: client.email } : {}),
    endereco: {
      pais: a.country,
      codigo_postal: a.postalCode,
      cidade: a.city,
      estado: a.region,
      logradouro: a.street,
      numero: a.number,
      complemento: a.complement,
      bairro: a.district || a.city,
    },
  }
}

interface NoteValues {
  serie: string
  nDps: number
  competencia: string
  description: string
  valueBrl: string
  valueForeign: string | null
}

export function buildPayload(settings: Settings, template: Template, client: Client, v: NoteValues) {
  const isExport = client.kind === 'foreign'
  const exp = template.export ?? { mode: '1', relationship: '0', resultCountry: '' }
  return {
    issuer: issuerPayload(settings),
    service: servicePayload(template),
    note: {
      serie: v.serie,
      numero: v.nDps,
      valor: v.valueBrl,
      descricao: v.description,
      competencia: v.competencia,
      tomador: tomadorPayload(client),
      comercio_exterior: isExport
        ? {
            exportacao: true,
            modo_prestacao: exp.mode,
            vinculo: exp.relationship,
            moeda: CURRENCIES[template.currency].bacen,
            valor_moeda: v.valueForeign,
            pais_resultado: exp.resultCountry || (client.kind === 'foreign' ? client.address.country : ''),
          }
        : null,
    },
  }
}
