import type { Environment } from '../../shared/schemas.ts'

export const NS = 'http://www.sped.fazenda.gov.br/nfse'
export const DSIG = 'http://www.w3.org/2000/09/xmldsig#'

/** ≤ 20 chars (TSVerAplic). */
export const VER_APLIC = 'nfse-local-1.0'
export const VERSAO = '1.01'

/**
 * The XSD package SEFIN applies. Both carry versao="1.01"; the date tells them apart:
 * 20260209 is production's, 20261020 (NT 009) is Produção Restrita's since 31/10/2026.
 */
export const LAYOUTS = ['20260209', '20261020'] as const
export type Layout = (typeof LAYOUTS)[number]

export const DEFAULT_LAYOUT: Record<Environment, Layout> = { producao: '20260209', homologacao: '20261020' }

export const ENDPOINTS = {
  producao: 'https://sefin.nfse.gov.br/SefinNacional',
  homologacao: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
} as const

export const ADN_ENDPOINTS = {
  producao: 'https://adn.nfse.gov.br',
  homologacao: 'https://adn.producaorestrita.nfse.gov.br',
} as const
