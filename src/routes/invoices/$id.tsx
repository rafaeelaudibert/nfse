import { formatMoney } from '@shared/money'
import { cancelRequestSchema, type CancelRequest } from '@shared/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Ban, Check, Copy, ExternalLink, FileCode2, FileDown, RotateCcw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useAppForm } from '@/components/form'
import { ErrorList } from '@/components/issue-dialog'
import { PageHeader } from '@/components/page-header'
import { EnvironmentBadge, StatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FieldGroup } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { api, formatDate, invalidateInvoices, publicLookupUrl, queries } from '@/lib/api'

export const Route = createFileRoute('/invoices/$id')({
  loader: ({ context: { queryClient }, params }) => queryClient.ensureQueryData(queries.invoice(params.id)),
  component: InvoiceDetail,
})

function InvoiceDetail() {
  const { id } = Route.useParams()
  const qc = useQueryClient()
  const { data: inv } = useSuspenseQuery(queries.invoice(id))
  const retry = useMutation({
    mutationFn: () => api.retry(id),
    onSuccess: (i) => {
      invalidateInvoices(qc, i)
      if (i.status === 'issued') toast.success(`NFS-e ${i.nNfse} issued`)
      else toast.error(i.status === 'rejected' ? 'Rejected again' : 'Still no confirmation')
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <>
      <PageHeader
        title={inv.nNfse ? `NFS-e nº ${inv.nNfse}` : `DPS ${inv.serie}/${inv.nDps}`}
        description={
          <span className="flex items-center gap-2">
            <StatusBadge status={inv.status} /> <EnvironmentBadge environment={inv.environment} />
          </span>
        }
        actions={
          <>
            {inv.hasXml && (
              <>
                <Button variant="outline" asChild>
                  <a href={`/api/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">
                    <FileDown /> PDF
                  </a>
                </Button>
                <Button variant="outline" asChild>
                  <a href={`/api/invoices/${inv.id}/xml`}>
                    <FileCode2 /> XML
                  </a>
                </Button>
              </>
            )}
            {inv.chave && (
              <Button variant="outline" asChild>
                <a href={publicLookupUrl(inv.environment, inv.chave)} target="_blank" rel="noreferrer">
                  <ExternalLink /> Public lookup
                </a>
              </Button>
            )}
            {(inv.status === 'rejected' || inv.status === 'error' || inv.status === 'pending') && (
              <Button onClick={() => retry.mutate()} disabled={retry.isPending}>
                {retry.isPending ? <Spinner /> : <RotateCcw />} Retry
              </Button>
            )}
            {inv.status === 'issued' && <CancelDialog id={inv.id} />}
          </>
        }
      />

      {(inv.status === 'rejected' || inv.status === 'error') && (
        <div className="mb-6 space-y-3">
          <Alert variant={inv.status === 'rejected' ? 'destructive' : 'default'}>
            <AlertTitle>{inv.status === 'rejected' ? 'Rejected — nothing was issued' : 'Not confirmed — retrying is safe'}</AlertTitle>
            <AlertDescription>
              {inv.status === 'rejected'
                ? 'Retry re-reads the current settings, template and client, keeping this DPS number and values.'
                : 'Retry first asks SEFIN whether this DPS already exists, so it never issues twice.'}
            </AlertDescription>
          </Alert>
          <ErrorList invoice={inv} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Service</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="whitespace-pre-wrap">{inv.description}</p>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <Item label="Client">{inv.clientName}</Item>
              <Item label="Template">
                {inv.templateId ? (
                  <Link to="/templates/$id" params={{ id: inv.templateId }} className="underline underline-offset-4">
                    {inv.templateName ?? 'Template'}
                  </Link>
                ) : (
                  '—'
                )}
              </Item>
              <Item label="Competência">{formatDate(inv.competencia)}</Item>
              <Item label="Issued at">{formatDate(inv.issuedAt, true)}</Item>
              <Item label="Created by">{inv.createdBy ?? '—'}</Item>
              <Item label="DPS">
                {inv.serie}/{inv.nDps}
              </Item>
            </dl>
            {inv.chave && (
              <div className="space-y-1">
                <p className="text-muted-foreground text-xs font-medium">Access key</p>
                <CopyText text={inv.chave} />
              </div>
            )}
            {inv.cancelledAt && (
              <Alert>
                <Ban />
                <AlertTitle>Cancelled on {formatDate(inv.cancelledAt, true)}</AlertTitle>
                <AlertDescription>{inv.cancelReason}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Value</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{formatMoney(inv.valueBrl, 'BRL')}</p>
            {inv.valueForeign && (
              <dl className="space-y-2 text-sm">
                <Item label="Foreign value">{formatMoney(inv.valueForeign, inv.currency)}</Item>
                <Item label="Exchange rate">
                  {inv.exchangeRate}
                  {inv.exchangeRateDate && <span className="text-muted-foreground"> · PTAX {formatDate(inv.exchangeRateDate)}</span>}
                </Item>
              </dl>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs font-medium">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  )
}

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="bg-muted hover:bg-muted/70 flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left font-mono text-xs break-all"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {text}
      {copied ? <Check className="size-3.5 shrink-0" /> : <Copy className="size-3.5 shrink-0" />}
    </button>
  )
}

function CancelDialog({ id }: { id: string }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const cancel = useMutation({
    mutationFn: (data: CancelRequest) => api.cancel(id, data),
    onSuccess: (inv) => {
      invalidateInvoices(qc, inv)
      toast.success('NFS-e cancelled')
      setOpen(false)
    },
  })
  const form = useAppForm({
    defaultValues: { motivo: '1', justificativa: '' } as CancelRequest,
    validators: { onChange: cancelRequestSchema },
    onSubmit: async ({ value }) => {
      await cancel.mutateAsync(cancelRequestSchema.parse(value)).catch(() => undefined)
    },
  })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive">
          <Ban /> Cancel NFS-e
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel this NFS-e?</DialogTitle>
          <DialogDescription>Registers a cancellation event (e101101) at SEFIN. Deadlines and conditions depend on the municipality.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.AppField name="motivo">
              {(f) => (
                <f.SelectField
                  label="Reason"
                  options={[
                    { value: '1', label: '1 · Issuing error' },
                    { value: '2', label: '2 · Service not provided' },
                    { value: '9', label: '9 · Other' },
                  ]}
                />
              )}
            </form.AppField>
            <form.AppField name="justificativa">{(f) => <f.TextareaField label="Justification" description="15 to 255 characters." rows={3} />}</form.AppField>
            {cancel.error && (
              <Alert variant="destructive">
                <AlertTitle>Cancellation failed</AlertTitle>
                <AlertDescription>{cancel.error.message}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Keep it
            </Button>
            <form.AppForm>
              <form.SubmitButton className="bg-destructive hover:bg-destructive/90 text-white">Cancel NFS-e</form.SubmitButton>
            </form.AppForm>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
