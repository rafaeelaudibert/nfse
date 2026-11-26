import { z } from 'zod'
import { digits, validCnpj, validCpf } from './documents.ts'

export const ENVIRONMENTS = ['homologacao', 'producao'] as const
export type Environment = (typeof ENVIRONMENTS)[number]


/**
 * Most DPS text types derive from the XSD's TSString: Latin-1 (U+0020–U+00FF), one line, no
 * leading/trailing spaces. Typographic characters are mapped to their ASCII look-alikes; anything
 * else outside Latin-1 is refused instead of being rejected later by SEFIN (E1235).
 */
function toLatin1Line(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212\u2022]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\s\u00A0]+/g, ' ')
    .trim()
}

const latin1 = (max: number) =>
  z
    .string()
    .transform(toLatin1Line)
    .refine((s) => /^[\x20-\xFF]*$/.test(s), 'Only Latin-1 characters (no emoji or symbols)')
    .refine((s) => s.length <= max, `At most ${max} characters`)

const decimal = z
  .string()
  .trim()
  .transform((s) => s.replace(/\s/g, ''))
  .refine((s) => /^\d+(\.\d{1,4})?$/.test(s), 'Use a number like 1234.56')

const percent = z
  .string()
  .trim()
  .refine((s) => /^\d{1,3}(\.\d{1,2})?$/.test(s) && Number(s) <= 100, 'A percentage from 0 to 100, up to 2 decimals')

const optionalDigits = (n: number, label: string) =>
  z
    .string()
    .trim()
    .transform(digits)
    .refine((s) => s === '' || s.length === n, `${label} must have ${n} digits`)

// ── Issuer (the company that issues the NFS-e) ─────────────────────────────────────────────────

export const settingsSchema = z.object({
  name: z.string().trim().min(1, 'Required'),
  cnpj: z
    .string()
    .trim()
    .transform(digits)
    .refine(validCnpj, 'Invalid CNPJ (check digits)'),
  /** IBGE code of the issuer's municipality. Porto Alegre = 4314902. */
  municipio: z.string().trim().regex(/^\d{7}$/, '7-digit IBGE code'),
  /** Only if the municipality registered the company in the national taxpayer register (CNC). */
  inscricaoMunicipal: z.string().trim().default(''),
  /** Special ISS regime (0 = none). */
  regEspTrib: z.coerce.number().int().min(0).max(9).default(0),
  /** DPS series. The government reserves 1–49999 for API issuers. */
  serie: z.coerce.number().int().min(1).max(49999).default(1),
  /** First nDPS to use when the counter for a series/environment does not exist yet. */
  firstDps: z.coerce.number().int().min(1).default(1),
  /** PTAX quote used to convert foreign-currency invoices to BRL. */
  exchangeRateType: z.enum(['compra', 'venda']).default('compra'),
})
export type Settings = z.infer<typeof settingsSchema>
export type SettingsInput = z.input<typeof settingsSchema>

export const PORTO_ALEGRE = '4314902'

// ── Clients (tomadores) ───────────────────────────────────────────────────────────────────────

export const foreignAddressSchema = z.object({
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'ISO country code, e.g. US')
    .refine((c) => c !== 'BR', 'Use a Brazilian client instead'),
  postalCode: z.string().trim().min(1, 'Required').max(11),
  city: z.string().trim().min(1, 'Required').max(60),
  region: z.string().trim().min(1, 'Required').max(60),
  street: latin1(255).refine(Boolean, 'Required'),
  number: latin1(60).refine(Boolean, 'Required'),
  complement: latin1(156).default(''),
  /** Required by the XSD even abroad; defaults to the city when empty. */
  district: latin1(60).default(''),
})

/** Brazilian address: only needed when the client withholds the ISS (E0237). */
const brazilAddressSchema = z.object({
  cep: z.string().trim().transform(digits).refine((s) => s.length === 8, 'CEP must have 8 digits'),
  /** IBGE code of the client's municipality. */
  municipio: z.string().trim().regex(/^\d{7}$/, '7-digit IBGE code'),
  street: latin1(255).refine(Boolean, 'Required'),
  number: latin1(60).default(''),
  complement: latin1(156).default(''),
  district: latin1(60).refine(Boolean, 'Required'),
})
export type BrazilAddress = z.infer<typeof brazilAddressSchema>
export type ForeignAddress = z.infer<typeof foreignAddressSchema>

const brClient = z.object({
  kind: z.literal('br'),
  name: z.string().trim().min(1, 'Required').max(300),
  document: z
    .string()
    .trim()
    .transform(digits)
    .refine((s) => (s.length === 14 ? validCnpj(s) : validCpf(s)), 'Invalid CPF or CNPJ (check digits)'),
  email: z.string().trim().email().max(80).or(z.literal('')).default(''),
  inscricaoMunicipal: z.string().trim().transform(digits).default(''),
  address: brazilAddressSchema.nullable().default(null),
})

const foreignClient = z.object({
  kind: z.literal('foreign'),
  name: z.string().trim().min(1, 'Required').max(300),
  /** Tax ID in the client's country (EIN, VAT…). Leave empty and pick a reason when there is none. */
  nif: z.string().trim().max(40).default(''),
  noNifReason: z.enum(['', '1', '2']).default(''),
  email: z.string().trim().email().max(80).or(z.literal('')).default(''),
  address: foreignAddressSchema,
})

export const clientSchema = z
  .discriminatedUnion('kind', [brClient, foreignClient])
  .superRefine((c, ctx) => {
    if (c.kind === 'foreign' && !c.nif && !c.noNifReason) {
      ctx.addIssue({ code: 'custom', path: ['nif'], message: 'Inform the tax ID or why there is none' })
    }
  })
export type ClientData = z.infer<typeof clientSchema>
export type Client = ClientData & { id: string; createdAt: string; updatedAt: string }

// ── Templates ──────────────────────────────────────────────────────────────────────────────────

/** Banco Central currency codes (comExt/tpMoeda). Exports can be priced in any of them, BRL included. */
export const CURRENCIES = {
  BRL: { bacen: '790', label: 'Real (BRL)', locale: 'pt-BR' },
  USD: { bacen: '220', label: 'US dollar (USD)', locale: 'en-US' },
  EUR: { bacen: '978', label: 'Euro (EUR)', locale: 'de-DE' },
  GBP: { bacen: '540', label: 'Pound sterling (GBP)', locale: 'en-GB' },
} as const
export type Currency = keyof typeof CURRENCIES
export const currencySchema = z.enum(Object.keys(CURRENCIES) as [Currency, ...Currency[]])

export const serviceSchema = z.object({
  /** Código de Tributação Nacional (LC 116 item, 6 digits). */
  cTribNac: z.string().trim().transform(digits).refine((s) => s.length === 6, '6 digits, e.g. 010101'),
  /** Municipal breakdown of the code, only where the municipality uses one. */
  cTribMun: optionalDigits(3, 'cTribMun').default(''),
  /** NBS item (9 digits). Required with the IBS/CBS group. */
  cNBS: z.string().trim().transform(digits).refine((s) => s.length === 9, '9 digits'),
  infoComplementares: latin1(2000).default(''),
  /** 1 = not withheld, 2 = withheld by the client. */
  tpRetISSQN: z.enum(['1', '2']).default('1'),
  /** PIS/COFINS CST: 00 = none, 08 = no incidence, 01 = taxable (cumulative)… */
  piscofinsCst: z.string().trim().regex(/^\d{2}$/, '2 digits').default('00'),
  /** PIS/COFINS/CSLL withholding type (NT 007). 0 = nothing withheld. Empty = omitted. */
  tpRetPisCofins: z.string().trim().regex(/^\d?$/, '1 digit').default('0'),
  /** Approximate tax burden (Lei 12.741/2012). */
  totTrib: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('none') }),
    z.object({
      mode: z.literal('percent'),
      federal: percent,
      estadual: percent,
      municipal: percent,
    }),
  ]),
  /** IBS/CBS classification — mandatory for Lucro Presumido/Real since Oct/Dec 2026. */
  ibscbs: z.object({
    cIndOp: z.string().trim().regex(/^\d{6}$/, '6 digits'),
    cst: z.string().trim().regex(/^\d{3}$/, '3 digits'),
    cClassTrib: z.string().trim().regex(/^\d{6}$/, '6 digits'),
    indFinal: z.enum(['0', '1']).default('0'),
  }),
})
export type Service = z.infer<typeof serviceSchema>

export const exportSchema = z.object({
  /** 1 cross-border · 2 consumption in Brazil · 3 temporary movement of people · 4 consumption abroad */
  mode: z.enum(['1', '2', '3', '4']).default('1'),
  /** 0 no relationship with the client … 6 other */
  relationship: z.enum(['0', '1', '2', '3', '4', '5', '6']).default('0'),
  /** Country where the result of the service happens (ISO). Defaults to the client's country. */
  resultCountry: z.string().trim().toUpperCase().regex(/^([A-Z]{2})?$/).refine((c) => c !== 'BR', 'Not BR').default(''),
})
export const DEFAULT_EXPORT = exportSchema.parse({})

export const templateSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(120),
  clientId: z.string().min(1, 'Pick a client'),
  /** Free text with {{placeholders}}; see shared/description.ts. */
  description: z.string().trim().min(1, 'Required').max(2000),
  currency: currencySchema.default('BRL'),
  /** Amount in `currency`. */
  amount: decimal,
  service: serviceSchema,
  export: exportSchema.nullable().default(null),
})
export type TemplateInput = z.input<typeof templateSchema>
export type TemplateData = z.infer<typeof templateSchema>
export type Template = TemplateData & { id: string; createdAt: string; updatedAt: string }

// ── Invoices ───────────────────────────────────────────────────────────────────────────────────

/** YYYY-MM-DD */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T12:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
  }, 'Not a valid date')

export const INVOICE_STATUSES = ['pending', 'issued', 'rejected', 'error', 'cancelled'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]

export const issueRequestSchema = z.object({
  /** Generated by the client when the dialog opens: double clicks never issue twice. */
  requestId: z.string().uuid(),
  templateId: z.string().min(1),
  /** Date of the service (dCompet), YYYY-MM-DD, never after today. */
  competencia: isoDate,
  /** Optional overrides of the template for this invoice. */
  description: z.string().trim().min(1).max(2000).optional(),
  amount: decimal.optional(),
  /** Required for foreign currencies: BRL per unit of the currency. */
  exchangeRate: decimal.optional(),
  exchangeRateDate: isoDate.optional(),
})
export type IssueRequest = z.input<typeof issueRequestSchema>
export type IssueRequestData = z.infer<typeof issueRequestSchema>

export interface InvoiceError {
  codigo?: string | null
  descricao?: string | null
  complemento?: string | null
  message?: string
}

export interface Invoice {
  id: string
  environment: Environment
  templateId: string | null
  templateName: string | null
  clientId: string | null
  clientName: string
  serie: string
  nDps: number
  status: InvoiceStatus
  competencia: string
  description: string
  valueBrl: string
  currency: Currency
  valueForeign: string | null
  exchangeRate: string | null
  exchangeRateDate: string | null
  chave: string | null
  nNfse: string | null
  errors: InvoiceError[]
  alerts: string[]
  hasXml: boolean
  createdAt: string
  issuedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

export const cancelRequestSchema = z.object({
  /** 1 = issuing error, 2 = service not provided, 9 = other */
  motivo: z.enum(['1', '2', '9']),
  justificativa: latin1(255).refine((s) => s.length >= 15, 'At least 15 characters'),
})
export type CancelRequest = z.infer<typeof cancelRequestSchema>

export interface ExchangeRate {
  currency: Currency
  type: 'compra' | 'venda'
  rate: string
  /** Business day of the PTAX closing bulletin used. */
  date: string
  quotedAt: string
}

export interface Status {
  environment: Environment
  settingsComplete: boolean
}

export type CertificateStatus =
  | { ok: true; holder: string; cnpj: string | null; notAfter: string; matchesIssuer: boolean | null }
  | { ok: false; error: string }
