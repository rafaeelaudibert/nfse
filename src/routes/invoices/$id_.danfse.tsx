import { formatMoney } from '@shared/money'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ExternalLink, Printer } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate, publicLookupUrl, queries } from '@/lib/api'

export const Route = createFileRoute('/invoices/$id_/danfse')({
  loader: ({ context: { queryClient }, params }) => queryClient.ensureQueryData(queries.invoice(params.id)),
  component: Danfse,
})

/** Reads fields from the authorized NFS-e XML by local name (first match, optionally under a parent). */
function reader(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const find = (name: string, scope: Element | Document = doc) => scope.getElementsByTagNameNS('*', name)[0] ?? null
  return {
    find,
    text: (name: string, scope?: Element | null) => (scope === null ? '' : (find(name, scope ?? doc)?.textContent?.trim() ?? '')),
  }
}

function Danfse() {
  const { id } = Route.useParams()
  const { data: inv } = useSuspenseQuery(queries.invoice(id))
  const { data: xml, isLoading } = useQuery({
    queryKey: ['invoice-xml', id],
    queryFn: () => fetch(`/api/invoices/${id}/xml`).then((r) => r.text()),
    enabled: inv.hasXml,
  })
  if (!inv.hasXml) return <p className="text-muted-foreground py-24 text-center">This invoice has no authorized XML.</p>
  if (isLoading || !xml) return <Skeleton className="mx-auto h-[1000px] max-w-3xl" />

  const { find, text } = reader(xml)
  const emit = find('emit')
  const toma = find('toma')
  const serv = find('serv')
  const ibscbs = find('IBSCBS')
  const tomaDoc = text('CNPJ', toma) || text('CPF', toma) || (text('NIF', toma) && `NIF ${text('NIF', toma)}`)
  const money = (v: string) => (v ? formatMoney(v, 'BRL') : '—')

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        {inv.chave && (
          <Button variant="outline" asChild>
            <a href={publicLookupUrl(inv.environment, inv.chave)} target="_blank" rel="noreferrer">
              <ExternalLink /> Official DANFSe (public lookup)
            </a>
          </Button>
        )}
        <Button onClick={() => window.print()}>
          <Printer /> Print / Save as PDF
        </Button>
      </div>
      <article className="space-y-4 rounded-lg border bg-white p-8 text-[13px] text-neutral-900 print:border-0 print:p-0">
        <header className="flex items-start justify-between border-b border-neutral-200 pb-4">
          <div>
            <p className="text-lg font-bold">DANFSe · NFS-e nº {text('nNFSe')}</p>
            <p className="text-neutral-500">Documento Auxiliar da Nota Fiscal de Serviço Eletrônica</p>
            {inv.environment !== 'producao' && <p className="mt-1 font-semibold text-red-600">SEM VALOR FISCAL — Produção Restrita</p>}
          </div>
          <dl className="text-right">
            <dt className="text-neutral-500">Emissão</dt>
            <dd>{formatDate(text('dhProc') || inv.issuedAt, true)}</dd>
            <dt className="mt-1 text-neutral-500">Competência</dt>
            <dd>{formatDate(text('dCompet'))}</dd>
          </dl>
        </header>
        <Section title="Chave de acesso">
          <p className="font-mono">{inv.chave}</p>
        </Section>
        <div className="grid grid-cols-2 gap-4">
          <Section title="Prestador">
            <p className="font-semibold">{text('xNome', emit)}</p>
            <p>CNPJ {text('CNPJ', emit)}</p>
            {text('IM', emit) && <p>IM {text('IM', emit)}</p>}
            <p>{text('xLocEmi')}</p>
          </Section>
          <Section title="Tomador">
            <p className="font-semibold">{text('xNome', toma)}</p>
            <p>{tomaDoc}</p>
            {text('cPais', toma) && (
              <p>
                {text('xCidade', toma)}, {text('xEstProvReg', toma)} · {text('cPais', toma)}
              </p>
            )}
            {text('email', toma) && <p>{text('email', toma)}</p>}
          </Section>
        </div>
        <Section title="Serviço">
          <p>
            Código {text('cTribNac', serv)}
            {text('cTribMun', serv) && `.${text('cTribMun', serv)}`} · NBS {text('cNBS', serv)} · {text('xTribNac')}
          </p>
          <p className="mt-2 whitespace-pre-wrap">{text('xDescServ', serv)}</p>
          {text('vServMoeda', serv) && (
            <p className="mt-2">
              Exportação · moeda {text('tpMoeda', serv)} · valor na moeda {text('vServMoeda', serv)} · resultado em {text('cPaisResult')}
            </p>
          )}
        </Section>
        <Section title="Valores">
          <dl className="grid grid-cols-3 gap-x-4 gap-y-2">
            <Value label="Valor do serviço">{money(text('vServ'))}</Value>
            <Value label="Base de cálculo ISS">{money(text('vBC'))}</Value>
            <Value label="ISS">{money(text('vISSQN'))}</Value>
            {ibscbs && <Value label="CBS">{money(text('vCBS', ibscbs))}</Value>}
            {ibscbs && <Value label="IBS">{money(text('vIBSTot', ibscbs) || text('vIBSUF', ibscbs))}</Value>}
            <Value label="Valor líquido">
              <span className="text-base font-bold">{money(text('vLiq'))}</span>
            </Value>
          </dl>
        </Section>
        {text('xInfComp') && (
          <Section title="Informações complementares">
            <p>{text('xInfComp')}</p>
          </Section>
        )}
        <p className="border-t border-neutral-200 pt-3 text-neutral-500">
          Consulte a autenticidade em nfse.gov.br/ConsultaPublica com a chave de acesso acima. Este documento é gerado a partir do XML autorizado; o leiaute
          oficial está disponível na consulta pública.
        </p>
      </article>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded border border-neutral-200 p-3">
      <h2 className="mb-1 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase">{title}</h2>
      {children}
    </section>
  )
}

function Value({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-neutral-500">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
