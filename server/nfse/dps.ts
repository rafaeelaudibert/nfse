/**
 * The DPS (Declaração de Prestação de Serviço) — port of PyNFSeNacional's `dps.montar_dps`,
 * limited to what this app issues: a Lucro Presumido / Real issuer (opSimpNac = 1), a client in
 * Brazil or abroad, optional export (comExt) and the IBS/CBS classification. Element order follows
 * the XSD of each layout; the output is byte-identical to the library's (see dps.test.ts).
 */
import { toFixed2 } from '../../shared/money.ts'
import type { BrazilAddress, Environment, ForeignAddress } from '../../shared/schemas.ts'
import { NS, VERSAO, type Layout } from './constants.ts'
import { digits, normDocument } from '../../shared/documents.ts'
import { el, serialize, txt, type XmlNode } from './xml.ts'

export type Tomador =
  | { kind: 'br'; document: string; name: string; email: string; inscricaoMunicipal: string; address: BrazilAddress | null }
  | { kind: 'foreign'; nif: string; noNifReason: string; name: string; email: string; address: ForeignAddress }

export interface DpsInput {
  environment: Environment
  layout: Layout
  dhEmi: string
  dCompet: string
  verAplic: string
  serie: string
  nDps: number
  issuer: { cnpj: string; municipio: string; inscricaoMunicipal: string; regEspTrib: number }
  tomador: Tomador
  service: { cTribNac: string; cTribMun: string; cNBS: string; description: string; infoComplementares: string }
  /** Value of the service in BRL. */
  value: string
  taxes: {
    tpRetISSQN: string
    piscofinsCst: string
    tpRetPisCofins: string
    /** Approximate tax burden in % (federal/state/municipal); null = indTotTrib 0. */
    totTrib: { federal: string; estadual: string; municipal: string } | null
  }
  /** Export of services: tribISSQN = 3 and the comExt group. */
  export: { mode: string; relationship: string; currency: string; foreignValue: string; resultCountry: string } | null
  ibscbs: { cIndOp: string; cst: string; cClassTrib: string; indFinal: string }
}

/** `Id` of the DPS (45 chars): DPS + IBGE(7) + inscription type(1) + CNPJ/CPF(14) + series(5) + nDPS(15). */
export function dpsId(issuer: DpsInput['issuer'], serie: string, nDps: number | string): string {
  const doc = normDocument(issuer.cnpj)
  return `DPS${issuer.municipio.slice(0, 7)}${doc.length === 14 ? '2' : '1'}${doc.padStart(14, '0')}${serie.padStart(5, '0')}${String(nDps).padStart(15, '0')}`
}

const cut = (s: string, n: number) => [...s.trim()].slice(0, n).join('')
const opt = (tag: string, value: string) => (value ? txt(tag, value) : null)

function tomadorNode(t: Tomador): XmlNode {
  if (t.kind === 'br') {
    const doc = normDocument(t.document)
    const a = t.address
    return el(
      'toma',
      {},
      txt(doc.length === 14 ? 'CNPJ' : 'CPF', doc),
      opt('IM', digits(t.inscricaoMunicipal)),
      opt('xNome', t.name.trim()),
      // <end> is all-or-nothing: an incomplete block is a schema error, so it is left out.
      a && digits(a.municipio).length === 7 && digits(a.cep).length === 8 && a.street.trim() && a.district.trim()
        ? el(
            'end',
            {},
            el('endNac', {}, txt('cMun', digits(a.municipio)), txt('CEP', digits(a.cep))),
            txt('xLgr', cut(a.street, 255)),
            txt('nro', cut(a.number, 60) || 'S/N'),
            opt('xCpl', cut(a.complement, 156)),
            txt('xBairro', cut(a.district, 60)),
          )
        : null,
      opt('email', cut(t.email, 80)),
    )
  }
  const a = t.address
  return el(
    'toma',
    {},
    t.nif.trim() ? txt('NIF', cut(t.nif, 40)) : txt('cNaoNIF', t.noNifReason),
    opt('xNome', t.name.trim()),
    el(
      'end',
      {},
      el(
        'endExt',
        {},
        txt('cPais', a.country.trim().toUpperCase()),
        txt('cEndPost', cut(a.postalCode, 11)),
        txt('xCidade', cut(a.city, 60)),
        txt('xEstProvReg', cut(a.region, 60)),
      ),
      txt('xLgr', cut(a.street, 255)),
      txt('nro', cut(a.number, 60) || 'S/N'),
      opt('xCpl', cut(a.complement, 156)),
      txt('xBairro', cut(a.district, 60)),
    ),
    opt('email', cut(t.email, 80)),
  )
}

/** The `infDPS` element (what gets signed). */
export function buildInfDps(d: DpsInput): XmlNode {
  const nt009 = d.layout === '20261020'
  const s = d.service
  const description = s.description
  const info = cut(s.infoComplementares, 2000)
  const exp = d.export
  const resultCountry = exp ? exp.resultCountry.trim().toUpperCase() || (d.tomador.kind === 'foreign' ? d.tomador.address.country.toUpperCase() : '') : ''

  return el(
    'infDPS',
    { Id: dpsId(d.issuer, d.serie, d.nDps) },
    txt('tpAmb', d.environment === 'homologacao' ? '2' : '1'),
    txt('dhEmi', d.dhEmi),
    txt('verAplic', d.verAplic),
    txt('serie', d.serie),
    txt('nDPS', d.nDps),
    txt('dCompet', d.dCompet),
    txt('tpEmit', '1'),
    // NT 009 moved finNFSe from the IBSCBS group to infDPS.
    nt009 && txt('finNFSe', '0'),
    txt('cLocEmi', d.issuer.municipio),
    // The issuer is the emitter: no name or address (E0128/E0121). IM only when the CNC has one.
    el(
      'prest',
      {},
      txt('CNPJ', normDocument(d.issuer.cnpj)),
      opt('IM', digits(d.issuer.inscricaoMunicipal)),
      el('regTrib', {}, txt('opSimpNac', '1'), txt('regEspTrib', d.issuer.regEspTrib)),
    ),
    tomadorNode(d.tomador),
    el(
      'serv',
      {},
      el('locPrest', {}, txt('cLocPrestacao', d.issuer.municipio)),
      el(
        'cServ',
        {},
        txt('cTribNac', s.cTribNac),
        opt('cTribMun', s.cTribMun),
        // NT 009 moved xDescServ after cNBS.
        !nt009 && txt('xDescServ', description),
        opt('cNBS', digits(s.cNBS)),
        nt009 && txt('xDescServ', description),
      ),
      exp &&
        el(
          'comExt',
          {},
          txt('mdPrestacao', exp.mode),
          txt('vincPrest', exp.relationship),
          txt('tpMoeda', exp.currency),
          txt('vServMoeda', toFixed2(exp.foreignValue)),
          txt('mecAFComexP', '01'),
          txt('mecAFComexT', '01'),
          txt('movTempBens', '1'),
          txt('mdic', '0'),
        ),
      info ? el('infoCompl', {}, txt('xInfComp', info)) : null,
    ),
    el(
      'valores',
      {},
      el('vServPrest', {}, txt('vServ', toFixed2(d.value))),
      el(
        'trib',
        {},
        el(
          'tribMun',
          {},
          txt('tribISSQN', exp ? '3' : '1'),
          exp && txt('cPaisResult', resultCountry),
          txt('tpRetISSQN', d.taxes.tpRetISSQN),
        ),
        el('tribFed', {}, el('piscofins', {}, txt('CST', d.taxes.piscofinsCst), opt('tpRetPisCofins', d.taxes.tpRetPisCofins.trim()))),
        el(
          'totTrib',
          {},
          d.taxes.totTrib
            ? el(
                'pTotTrib',
                {},
                txt('pTotTribFed', toFixed2(d.taxes.totTrib.federal)),
                txt('pTotTribEst', toFixed2(d.taxes.totTrib.estadual)),
                txt('pTotTribMun', toFixed2(d.taxes.totTrib.municipal)),
              )
            : txt('indTotTrib', '0'),
        ),
      ),
    ),
    ibscbsNode(d.ibscbs, nt009),
  )
}

/**
 * IBSCBS: only the classification; SEFIN computes the values. Production layout:
 * finNFSe → indFinal? → cIndOp → indDest → valores/trib/gIBSCBS(CST → cClassTrib).
 * NT 009: finNFSe leaves the group and CST/cClassTrib go straight under valores/trib.
 */
function ibscbsNode(g: DpsInput['ibscbs'], nt009: boolean): XmlNode {
  const classification = [txt('CST', g.cst), txt('cClassTrib', g.cClassTrib)]
  return el(
    'IBSCBS',
    {},
    !nt009 && txt('finNFSe', '0'),
    opt('indFinal', g.indFinal.trim()),
    txt('cIndOp', g.cIndOp),
    txt('indDest', '0'),
    el('valores', {}, nt009 ? el('trib', {}, ...classification) : el('trib', {}, el('gIBSCBS', {}, ...classification))),
  )
}

/** The unsigned DPS document (no prolog), as PyNFSeNacional serializes it. */
export function buildDps(d: DpsInput): { inf: XmlNode; root: XmlNode; xml: string } {
  const inf = buildInfDps(d)
  const root = el('DPS', { xmlns: NS, versao: VERSAO }, inf)
  return { inf, root, xml: serialize(root) }
}
