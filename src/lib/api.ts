import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type {
  CancelRequest,
  CertificateStatus,
  Client,
  ClientData,
  Currency,
  ExchangeRate,
  Invoice,
  IssueRequest,
  Settings,
  SettingsInput,
  Status,
  Template,
  TemplateData,
} from '@shared/schemas'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message)
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 204) return undefined as T
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  // Issuing returns the invoice with 422/202 when SEFIN rejects or does not answer: not an exception.
  if (!res.ok && !(data && typeof data === 'object' && 'status' in data && 'nDps' in data)) {
    throw new ApiError((data as { error?: string } | null)?.error ?? `HTTP ${res.status}`, res.status, data)
  }
  return data as T
}

export const api = {
  status: () => request<Status>('GET', '/status'),
  certificate: () => request<CertificateStatus>('GET', '/certificate'),
  convenio: () => request<{ convenio: Record<string, unknown> | null }>('GET', '/convenio'),
  aliquota: (cTribNac: string, cTribMun: string, competencia?: string) =>
    request<{ aliquotas: { Incidencia?: string; Aliq?: number; DtIni?: string; DtFim?: string | null }[] }>(
      'GET',
      `/aliquota?${new URLSearchParams({ cTribNac, cTribMun, ...(competencia ? { competencia } : {}) })}`,
    ),
  exchangeRate: (currency: Currency, date?: string) =>
    request<ExchangeRate>('GET', `/exchange-rate?${new URLSearchParams({ currency, ...(date ? { date } : {}) })}`),

  settings: () => request<Settings | null>('GET', '/settings'),
  saveSettings: (data: SettingsInput) => request<Settings>('PUT', '/settings', data),

  clients: () => request<Client[]>('GET', '/clients'),
  createClient: (data: ClientData) => request<Client>('POST', '/clients', data),
  updateClient: (id: string, data: ClientData) => request<Client>('PUT', `/clients/${id}`, data),
  deleteClient: (id: string) => request<void>('DELETE', `/clients/${id}`),

  templates: () => request<Template[]>('GET', '/templates'),
  template: (id: string) => request<Template>('GET', `/templates/${id}`),
  createTemplate: (data: TemplateData) => request<Template>('POST', '/templates', data),
  updateTemplate: (id: string, data: TemplateData) => request<Template>('PUT', `/templates/${id}`, data),
  deleteTemplate: (id: string) => request<void>('DELETE', `/templates/${id}`),

  invoices: (params: { templateId?: string; status?: string; limit?: number } = {}) =>
    request<Invoice[]>('GET', `/invoices?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}`),
  invoice: (id: string) => request<Invoice>('GET', `/invoices/${id}`),
  issue: (data: IssueRequest) => request<Invoice>('POST', '/invoices', data),
  retry: (id: string) => request<Invoice>('POST', `/invoices/${id}/retry`),
  cancel: (id: string, data: CancelRequest) => request<Invoice>('POST', `/invoices/${id}/cancel`, data),
}

export const queries = {
  status: () => queryOptions({ queryKey: ['status'], queryFn: api.status, staleTime: 60_000 }),
  settings: () => queryOptions({ queryKey: ['settings'], queryFn: api.settings }),
  clients: () => queryOptions({ queryKey: ['clients'], queryFn: api.clients }),
  templates: () => queryOptions({ queryKey: ['templates'], queryFn: api.templates }),
  template: (id: string) => queryOptions({ queryKey: ['templates', id], queryFn: () => api.template(id) }),
  invoices: (params: { templateId?: string; status?: string; limit?: number } = {}) =>
    queryOptions({ queryKey: ['invoices', params], queryFn: () => api.invoices(params) }),
  invoice: (id: string) => queryOptions({ queryKey: ['invoice', id], queryFn: () => api.invoice(id) }),
  exchangeRate: (currency: Currency, date?: string) =>
    queryOptions({
      queryKey: ['exchange-rate', currency, date],
      queryFn: () => api.exchangeRate(currency, date),
      enabled: currency !== 'BRL',
      staleTime: 30 * 60_000,
    }),
}

export function invalidateInvoices(qc: QueryClient, invoice?: Invoice) {
  qc.invalidateQueries({ queryKey: ['invoices'] })
  if (invoice) qc.setQueryData(['invoice', invoice.id], invoice)
}

export function publicLookupUrl(environment: string, chave: string) {
  const host = environment === 'producao' ? 'www.nfse.gov.br' : 'www.producaorestrita.nfse.gov.br'
  return `https://${host}/ConsultaPublica/?tpc=1&chave=${chave}`
}

export function todayInBrazil() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

export function formatDate(iso: string | null | undefined, withTime = false) {
  if (!iso) return '—'
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return new Intl.DateTimeFormat('pt-BR', withTime ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'short' }).format(d)
}
