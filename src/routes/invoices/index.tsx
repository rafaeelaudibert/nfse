import { INVOICE_STATUSES } from '@shared/schemas'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { z } from 'zod'
import { InvoiceTable } from '@/components/invoice-table'
import { PageHeader } from '@/components/page-header'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { queries } from '@/lib/api'

const search = z.object({ status: z.enum(INVOICE_STATUSES).optional() })

export const Route = createFileRoute('/invoices/')({
  validateSearch: search,
  component: Invoices,
})

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'issued', label: 'Issued' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'error', label: 'Unconfirmed' },
  { value: 'cancelled', label: 'Cancelled' },
] as const

function Invoices() {
  const { status } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data, isLoading } = useQuery(queries.invoices({ status, limit: 200 }))

  return (
    <>
      <PageHeader title="Invoices" description="Every DPS sent from here, in the current environment." />
      <Tabs
        value={status ?? 'all'}
        onValueChange={(v) => navigate({ search: { status: v === 'all' ? undefined : (v as (typeof INVOICE_STATUSES)[number]) } })}
        className="mb-4"
      >
        <TabsList>
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value}>
              {f.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : data && data.length > 0 ? (
        <InvoiceTable invoices={data} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>No invoices</EmptyTitle>
            <EmptyDescription>Issued notes show up here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  )
}
