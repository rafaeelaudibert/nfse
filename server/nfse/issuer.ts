/**
 * Issuing and cancelling — port of PyNFSeNacional's `Emissor.emitir` / `Emissor.cancelar` for an
 * explicit nDPS (the app owns numbering).
 */
import { DEFAULT_LAYOUT, VER_APLIC, type Layout } from './constants.ts'
import type { Certificate } from './certificate.ts'
import { dhEmi } from './clock.ts'
import { buildDps, dpsId, type DpsInput } from './dps.ts'
import { buildCancelEvent, cleanKey, type CancelInput } from './event.ts'
import type { Environment } from '../../shared/schemas.ts'
import { errorText, tag, type EventOutcome, type Sefin, type SefinError } from './sefin.ts'
import { signDocument } from './sign.ts'

export type DpsRequest = Omit<DpsInput, 'layout' | 'dhEmi' | 'verAplic'>

export interface EmitResult {
  /** `recovered`: this DPS had already become a note (a retry after a lost answer). */
  status: 'issued' | 'recovered' | 'rejected'
  chave: string | null
  nNfse: string | null
  xml: string | null
  errors: SefinError[]
  alerts: string[]
  layout: Layout
}

/** nNFSe from the access key (positions 24–36). */
const numberFromKey = (chave: string | null) => (chave && /^\d{50}$/.test(chave) ? String(Number(chave.slice(23, 36))) : null)

/** A schema refusal (E1235) that mentions finNFSe means SEFIN applies the other XSD package. */
const layoutRefused = (errors: SefinError[]) => errors[0]?.codigo === 'E1235' && errorText(errors).includes('finNFSe')
const otherLayout = (layout: Layout): Layout => (layout === '20261020' ? '20260209' : '20261020')

/**
 * Sends the DPS. Safe to repeat with the same nDPS: if SEFIN already has this DPS, the note is
 * recovered instead of issued again. When SEFIN switches XSD package before we do, the same DPS
 * is re-sent once in the other layout (a schema refusal creates nothing).
 */
export async function emit(sefin: Sefin, cert: Certificate, d: DpsRequest, knownLayout: Layout | null): Promise<EmitResult> {
  const idDps = dpsId(d.issuer, d.serie, d.nDps)
  let layout = knownLayout ?? DEFAULT_LAYOUT[d.environment]

  if (await sefin.dpsExists(idDps)) {
    const chave = await sefin.dpsKey(idDps)
    const xml = chave ? await sefin.nfse(chave).catch(() => null) : null
    return {
      status: 'recovered',
      chave,
      xml,
      nNfse: (xml && tag(xml, 'nNFSe')) ?? numberFromKey(chave),
      errors: chave ? [] : [{ codigo: null, descricao: 'DPS already issued, but its access key could not be fetched — check the portal', complemento: null }],
      alerts: [],
      layout,
    }
  }

  const send = (l: Layout) => {
    const { root, inf } = buildDps({ ...d, layout: l, dhEmi: dhEmi(), verAplic: VER_APLIC })
    return sefin.emit(signDocument(root, inf, cert.key, cert.certDer))
  }

  let res = await send(layout)
  if (!res.ok && layoutRefused(res.errors)) {
    const second = await send(otherLayout(layout))
    if (second.ok || !layoutRefused(second.errors)) {
      res = second
      layout = otherLayout(layout)
    }
  }
  return {
    status: res.ok ? 'issued' : 'rejected',
    chave: res.chave,
    nNfse: res.nNfse ?? numberFromKey(res.chave),
    xml: res.xml,
    errors: res.ok ? [] : res.errors.length ? res.errors : [{ codigo: null, descricao: res.message ?? 'Rejected by SEFIN', complemento: null }],
    alerts: res.alerts,
    layout,
  }
}

/** `registered` means the note is cancelled. */
export interface CancelResult {
  outcome: EventOutcome
  message: string | null
}

const CANCELLING_EVENTS = ['101101', '105102', '105104', '305101']

/**
 * Direct cancellation (e101101). E0840 ("an event is already linked") does not prove the note is
 * cancelled — it also comes back when only an analysis request exists — so the events are checked.
 */
export async function cancel(
  sefin: Sefin,
  cert: Certificate,
  c: { environment: Environment; chave: string; author: string; reason: CancelInput['reason']; justification: string },
): Promise<CancelResult> {
  const { root, inf } = buildCancelEvent({ ...c, dhEvento: dhEmi(), verAplic: VER_APLIC })
  const chave = cleanKey(c.chave)
  const r = await sefin.registerEvent(chave, signDocument(root, inf, cert.key, cert.certDer))
  if (r.outcome === 'registered') return { outcome: r.outcome, message: null }
  if (r.errors.some((e) => e.codigo === 'E0840')) {
    try {
      for (const type of CANCELLING_EVENTS) {
        if (await sefin.eventRegistered(chave, type)) return { outcome: 'registered', message: 'The note was already cancelled.' }
      }
      if (await sefin.eventRegistered(chave, '101103')) {
        return { outcome: 'refused', message: '[E0840] The note has a pending cancellation analysis request; it stays valid until the municipality decides.' }
      }
    } catch {
      /* could not check: fall through to ambiguous */
    }
    return { outcome: 'ambiguous', message: '[E0840] A cancellation event is linked, but it could not be confirmed.' }
  }
  return { outcome: r.outcome, message: r.message }
}
