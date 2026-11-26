import { formatMoney } from '@shared/money'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Globe2, LayoutTemplate, Plus } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { queries } from '@/lib/api'

export const Route = createFileRoute('/templates/')({
  loader: ({ context: { queryClient } }) => Promise.all([queryClient.ensureQueryData(queries.templates()), queryClient.ensureQueryData(queries.clients())]),
  component: Templates,
})

function Templates() {
  const { data: templates } = useSuspenseQuery(queries.templates())
  const { data: clients } = useSuspenseQuery(queries.clients())
  const clientById = new Map(clients.map((c) => [c.id, c]))
  return (
    <>
      <PageHeader
        title="Templates"
        description="Reusable invoices: client, service codes, taxes and description."
        actions={
          <Button asChild>
            <Link to="/templates/new">
              <Plus /> New template
            </Link>
          </Button>
        }
      />
      {templates.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutTemplate />
            </EmptyMedia>
            <EmptyTitle>No templates yet</EmptyTitle>
            <EmptyDescription>Create one per recurring invoice.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to="/templates/new">
                <Plus /> New template
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Service</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((t) => {
                const client = clientById.get(t.clientId)
                return (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">
                      <Link to="/templates/$id" params={{ id: t.id }} className="hover:underline">
                        {t.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {client?.name ?? '—'}
                        {client?.kind === 'foreign' && (
                          <Badge variant="secondary">
                            <Globe2 /> Export
                          </Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {t.service.cTribNac} · NBS {t.service.cNBS}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(t.amount, t.currency)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  )
}
