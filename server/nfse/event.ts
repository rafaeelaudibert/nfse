/** Cancellation request (pedRegEvento e101101) — port of PyNFSeNacional's `eventos.montar_cancelamento`. */
import type { Environment } from '../../shared/schemas.ts'
import { NS, VERSAO } from './constants.ts'
import { normDocument } from '../../shared/documents.ts'
import { el, txt, type XmlNode } from './xml.ts'

export interface CancelInput {
  environment: Environment
  chave: string
  author: string
  reason: 1 | 2 | 9
  justification: string
  dhEvento: string
  verAplic: string
}

export const cleanKey = (chave: string) => chave.trim().toUpperCase().replace(/^NFS/, '').replace(/[^0-9A-Z]/g, '')

export function buildCancelEvent(c: CancelInput): { inf: XmlNode; root: XmlNode } {
  const key = cleanKey(c.chave)
  const author = normDocument(c.author)
  const inf = el(
    'infPedReg',
    { Id: `PRE${key}101101` },
    txt('tpAmb', c.environment === 'producao' ? '1' : '2'),
    txt('verAplic', c.verAplic),
    txt('dhEvento', c.dhEvento),
    txt(author.length === 14 ? 'CNPJAutor' : 'CPFAutor', author),
    txt('chNFSe', key),
    // SEFIN wants the accented text, although the published XSD lists it without accents.
    el('e101101', {}, txt('xDesc', 'Cancelamento de NFS-e'), txt('cMotivo', c.reason), txt('xMotivo', c.justification.trim())),
  )
  return { inf, root: el('pedRegEvento', { xmlns: NS, versao: VERSAO }, inf) }
}
