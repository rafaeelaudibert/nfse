import { z } from 'zod'

export const ENVIRONMENTS = ['homologacao', 'producao'] as const
export type Environment = (typeof ENVIRONMENTS)[number]

export const onlyDigits = (s: string) => s.replace(/\D/g, '')

const decimal = z
  .string()
  .trim()
  .transform((s) => s.replace(/\s/g, ''))
  .refine((s) => /^\d+(\.\d{1,4})?$/.test(s), 'Use a number like 1234.56')

const optionalDigits = (n: number, label: string) =>
  z
    .string()
    .trim()
    .transform(onlyDigits)
    .refine((s) => s === '' || s.length === n, `${label} must have ${n} digits`)

// ── Issuer (the company that issues the NFS-e) ─────────────────────────────────────────────────

export const settingsSchema = z.object({
  name: z.string().trim().min(1, 'Required'),
  cnpj: z
    .string()
    .trim()
    .transform(onlyDigits)
    .refine((s) => s.length === 14, 'CNPJ must have 14 digits'),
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
  street: z.string().trim().min(1, 'Required').max(255),
  number: z.string().trim().min(1, 'Required').max(60),
  complement: z.string().trim().max(156).default(''),
  /** Required by the XSD even abroad; defaults to the city when empty. */
  district: z.string().trim().max(60).default(''),
})

const brClient = z.object({
  kind: z.literal('br'),
  name: z.string().trim().min(1, 'Required').max(300),
  document: z
    .string()
    .trim()
    .transform(onlyDigits)
    .refine((s) => s.length === 11 || s.length === 14, 'CPF (11) or CNPJ (14) digits'),
  email: z.string().trim().email().or(z.literal('')).default(''),
  inscricaoMunicipal: z.string().trim().default(''),
})

const foreignClient = z.object({
  kind: z.literal('foreign'),
  name: z.string().trim().min(1, 'Required').max(300),
  /** Tax ID in the client's country (EIN, VAT…). Leave empty and pick a reason when there is none. */
  nif: z.string().trim().max(40).default(''),
  noNifReason: z.enum(['', '1', '2']).default(''),
  email: z.string().trim().email().or(z.literal('')).default(''),
  address: foreignAddressSchema,
})

export const clientSchema = z
  .discriminatedUnion('kind', [brClient, foreignClient])
  .superRefine((c, ctx) => {
    if (c.kind === 'foreign' && !c.nif && !c.noNifReason) {
      ctx.addIssue({ code: 'custom', path: ['nif'], message: 'Inform the tax ID or why there is none' })
    }
  })
export type ClientInput = z.input<typeof clientSchema>
export type ClientData = z.infer<typeof clientSchema>
export type Client = ClientData & { id: string; createdAt: string; updatedAt: string }

// ── Templates ──────────────────────────────────────────────────────────────────────────────────

/** BACEN currency codes accepted in comExt/tpMoeda. */
export const CURRENCIES = {
  BRL: { bacen: null, label: 'Real (BRL)', locale: 'pt-BR' },
  USD: { bacen: '220', label: 'US dollar (USD)', locale: 'en-US' },
  EUR: { bacen: '978', label: 'Euro (EUR)', locale: 'de-DE' },
  GBP: { bacen: '540', label: 'Pound sterling (GBP)', locale: 'en-GB' },
} as const
export type Currency = keyof typeof CURRENCIES
export const currencySchema = z.enum(Object.keys(CURRENCIES) as [Currency, ...Currency[]])

export const serviceSchema = z.object({
  /** Código de Tributação Nacional (LC 116 item, 6 digits). */
  cTribNac: z.string().trim().transform(onlyDigits).refine((s) => s.length === 6, '6 digits, e.g. 010101'),
  /** Municipal breakdown of the code, only where the municipality uses one. */
  cTribMun: optionalDigits(3, 'cTribMun').default(''),
  /** NBS item (9 digits). Required with the IBS/CBS group. */
  cNBS: z.string().trim().transform(onlyDigits).refine((s) => s.length === 9, '9 digits'),
  infoComplementares: z.string().trim().max(2000).default(''),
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
      federal: decimal,
      estadual: decimal,
      municipal: decimal,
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
  resultCountry: z.string().trim().toUpperCase().regex(/^([A-Z]{2})?$/).default(''),
})
export type ExportInfo = z.infer<typeof exportSchema>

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

export const INVOICE_STATUSES = ['pending', 'issued', 'rejected', 'error', 'cancelled'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]

export const issueRequestSchema = z.object({
  /** Generated by the client when the dialog opens: double clicks never issue twice. */
  requestId: z.string().uuid(),
  templateId: z.string().min(1),
  /** Date of the service (dCompet), YYYY-MM-DD, never after today. */
  competencia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Optional overrides of the template for this invoice. */
  description: z.string().trim().min(1).max(2000).optional(),
  amount: decimal.optional(),
  /** Required for foreign currencies: BRL per unit of the currency. */
  exchangeRate: decimal.optional(),
  exchangeRateDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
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
  createdBy: string | null
  createdAt: string
  issuedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

export const cancelRequestSchema = z.object({
  /** 1 = issuing error, 2 = service not provided, 9 = other */
  motivo: z.enum(['1', '2', '9']),
  justificativa: z.string().trim().min(15, 'At least 15 characters').max(255),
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
  user: string | null
  settingsComplete: boolean
  certificate:
    | { ok: true; holder: string; cnpj: string | null; notAfter: string; matchesIssuer: boolean | null }
    | { ok: false; error: string }
    | null
}
