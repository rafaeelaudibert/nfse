import { renderDescription } from '@shared/description'
import { formatMoney } from '@shared/money'
import type { Template } from '@shared/schemas'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Globe2, LayoutTemplate, Plus, Send } from 'lucide-react'
import { useMemo, useState } from 'react'
import { InvoiceTable } from '@/components/invoice-table'
import { IssueDialog } from '@/components/issue-dialog'
import { PageHeader } from '@/components/page-header'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { formatDate, queries, todayInBrazil } from '@/lib/api'

export const Route = createFileRoute('/')({
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(queries.templates()),
      queryClient.ensureQueryData(queries.clients()),
      queryClient.ensureQueryData(queries.status()),
    ]),
  component: Dashboard,
})

function Dashboard() {
  const { data: templates } = useSuspenseQuery(queries.templates())
  const { data: clients } = useSuspenseQuery(queries.clients())
  const { data: status } = useSuspenseQuery(queries.status())
  const { data: recent = [] } = useQuery(queries.invoices({ limit: 100 }))
  const [issuing, setIssuing] = useState<Template | null>(null)

  const clientById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients])
  const lastIssued = useMemo(() => {
    const map = new Map<string, string>()
    for (const inv of recent) if (inv.status === 'issued' && inv.templateId && !map.has(inv.templateId)) map.set(inv.templateId, inv.issuedAt ?? inv.createdAt)
    return map
  }, [recent])

  return (
    <>
      <PageHeader
        title="Issue NFS-e"
        description="Pick a template and issue it with one click."
        actions={
          <Button variant="outline" asChild>
            <Link to="/templates/new">
              <Plus /> New template
            </Link>
          </Button>
        }
      />

      {!status.settingsComplete && (
        <Alert className="mb-6">
          <AlertTitle>Set up the issuer first</AlertTitle>
          <AlertDescription>
            <p>
              Add your company's CNPJ and municipality in{' '}
              <Link to="/settings" className="underline underline-offset-4">
                Settings
              </Link>
              .
            </p>
          </AlertDescription>
        </Alert>
      )}

      {templates.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutTemplate />
            </EmptyMedia>
            <EmptyTitle>No templates yet</EmptyTitle>
            <EmptyDescription>A template holds the client, service codes, taxes and a description like “Services – {'{{month}}'} {'{{ano}}'}”.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to="/templates/new">
                <Plus /> Create a template
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => {
            const client = clientById.get(t.clientId)
            const last = lastIssued.get(t.id)
            return (
              <Card key={t.id} className="group transition-shadow hover:shadow-md">
                <CardHeader>
                  <CardTitle className="truncate">{t.name}</CardTitle>
                  <CardDescription className="truncate">{client?.name ?? 'Unknown client'}</CardDescription>
                  <CardAction>
                    {client?.kind === 'foreign' ? (
                      <Badge variant="secondary">
                        <Globe2 /> Export
                      </Badge>
                    ) : (
                      <Badge variant="outline">Brazil</Badge>
                    )}
                  </CardAction>
                </CardHeader>
                <CardContent className="flex-1 space-y-3">
                  <p className="text-2xl font-semibold tracking-tight tabular-nums">{formatMoney(t.amount, t.currency)}</p>
                  <p className="text-muted-foreground line-clamp-2 text-sm">{renderDescription(t.description, { competencia: todayInBrazil(), currency: t.currency, amount: t.amount })}</p>
                </CardContent>
                <CardFooter className="justify-between gap-2">
                  <span className="text-muted-foreground text-xs">{last ? `Last issued ${formatDate(last)}` : 'Never issued'}</span>
                  <Button onClick={() => setIssuing(t)} disabled={!status.settingsComplete}>
                    <Send /> Issue
                  </Button>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}

      {recent.length > 0 && (
        <section className="mt-12">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-heading text-lg font-semibold">Recent invoices</h2>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/invoices">
                All invoices <ArrowRight />
              </Link>
            </Button>
          </div>
          <InvoiceTable invoices={recent.slice(0, 8)} />
        </section>
      )}

      {issuing && (
        <IssueDialog template={issuing} client={clientById.get(issuing.clientId)} open={issuing !== null} onOpenChange={(o) => !o && setIssuing(null)} />
      )}
    </>
  )
}
