import { renderDescription } from '@shared/description'
import { convertToBrl, formatMoney, toFixed2 } from '@shared/money'
import type { Client, Invoice, Template } from '@shared/schemas'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, CheckCircle2, ExternalLink, FileDown, RotateCcw, Send } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { api, formatDate, invalidateInvoices, publicLookupUrl, queries, todayInBrazil } from '@/lib/api'

const AMOUNT = /^\d+(\.\d{1,4})?$/

export function IssueDialog({
  template,
  client,
  open,
  onOpenChange,
}: {
  template: Template
  client: Client | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const qc = useQueryClient()
  const { data: status } = useQuery(queries.status())
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [competencia, setCompetencia] = useState(todayInBrazil)
  const [description, setDescription] = useState(template.description)
  const [amount, setAmount] = useState(template.amount)
  const [rateOverride, setRateOverride] = useState<string | null>(null)
  const [retried, setRetried] = useState<Invoice | null>(null)

  useEffect(() => {
    if (!open) return
    // A fresh idempotency key per dialog opening: double-clicks inside it never issue twice.
    setRequestId(crypto.randomUUID())
    setCompetencia(todayInBrazil())
    setDescription(template.description)
    setAmount(template.amount)
    setRateOverride(null)
  }, [open, template])

  const foreign = template.currency !== 'BRL'
  const rateQuery = useQuery({ ...queries.exchangeRate(template.currency), enabled: open && foreign })
  const rate = rateOverride ?? rateQuery.data?.rate ?? ''
  const amountOk = AMOUNT.test(amount)
  const rateOk = !foreign || AMOUNT.test(rate)
  const valueBrl = amountOk && rateOk ? (foreign ? convertToBrl(amount, rate) : toFixed2(amount)) : null
  const rendered = renderDescription(description, { competencia, currency: template.currency, amount, exchangeRate: rate || undefined })

  const issue = useMutation({
    mutationFn: () =>
      api.issue({
        requestId,
        templateId: template.id,
        competencia,
        description: description === template.description ? undefined : description,
        amount,
        ...(foreign ? { exchangeRate: rate, exchangeRateDate: rateOverride ? undefined : rateQuery.data?.date } : {}),
      }),
    onSuccess: (inv) => {
      invalidateInvoices(qc, inv)
      if (inv.status === 'issued') toast.success(`NFS-e ${inv.nNfse} issued`)
    },
    onError: (e) => toast.error(e.message),
  })
  const retry = useMutation({
    mutationFn: (id: string) => api.retry(id),
    onSuccess: (inv) => {
      invalidateInvoices(qc, inv)
      setRetried(inv)
    },
    onError: (e) => toast.error(e.message),
  })
  const { reset: resetIssue } = issue
  useEffect(() => {
    if (open) {
      resetIssue()
      setRetried(null)
    }
  }, [open, resetIssue])
  const result = retried ?? issue.data

  const canSubmit = amountOk && rateOk && valueBrl !== null && Number(valueBrl) > 0 && rendered.trim().length > 0 && competencia <= todayInBrazil()
  const production = status?.environment === 'producao'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{template.name}</DialogTitle>
          <DialogDescription>
            {client?.name}
            {client?.kind === 'foreign' && ' · export of services'}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <IssueResult invoice={result} retrying={retry.isPending} onRetry={() => retry.mutate(result.id)} onClose={() => onOpenChange(false)} />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (canSubmit) issue.mutate()
            }}
          >
            <FieldGroup className="gap-4">
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel htmlFor="competencia">Competência</FieldLabel>
                  <Input id="competencia" type="date" value={competencia} max={todayInBrazil()} onChange={(e) => setCompetencia(e.target.value)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="amount">Amount</FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>
                      <InputGroupText>{template.currency}</InputGroupText>
                    </InputGroupAddon>
                    <InputGroupInput
                      id="amount"
                      inputMode="decimal"
                      value={amount}
                      aria-invalid={!amountOk}
                      onChange={(e) => setAmount(e.target.value.replace(',', '.'))}
                    />
                  </InputGroup>
                </Field>
              </div>

              {foreign && (
                <Field>
                  <FieldLabel htmlFor="rate">Exchange rate (BRL per {template.currency})</FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id="rate"
                      inputMode="decimal"
                      placeholder={rateQuery.isLoading ? 'Fetching PTAX…' : ''}
                      value={rate}
                      aria-invalid={!rateOk && !rateQuery.isLoading}
                      onChange={(e) => setRateOverride(e.target.value.replace(',', '.'))}
                    />
                    {rateQuery.isLoading && (
                      <InputGroupAddon align="inline-end">
                        <Spinner />
                      </InputGroupAddon>
                    )}
                  </InputGroup>
                  <FieldDescription>
                    {rateQuery.isLoading && !rateOverride
                      ? 'Fetching the PTAX rate from Banco Central…'
                      : rateQuery.data && !rateOverride
                      ? `PTAX ${rateQuery.data.type} of ${formatDate(rateQuery.data.date)} (Banco Central).`
                      : rateQuery.error
                        ? `Could not fetch PTAX: ${rateQuery.error.message}. Type the rate.`
                        : 'Custom rate.'}
                  </FieldDescription>
                </Field>
              )}

              <Field>
                <FieldLabel htmlFor="description">Description</FieldLabel>
                <Textarea id="description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
                <FieldDescription className="bg-muted/60 text-foreground rounded-md p-2.5 text-sm whitespace-pre-wrap">{rendered}</FieldDescription>
              </Field>

              <div className="bg-muted/40 flex items-center justify-between rounded-lg border px-4 py-3">
                <span className="text-muted-foreground text-sm">NFS-e value</span>
                <span className="text-xl font-semibold tabular-nums">{valueBrl ? formatMoney(valueBrl, 'BRL') : '—'}</span>
              </div>

              {production && (
                <p className="text-muted-foreground flex items-center gap-2 text-xs">
                  <AlertTriangle className="size-3.5 text-amber-500" /> Production: this issues a real fiscal document.
                </p>
              )}
            </FieldGroup>
            <DialogFooter className="mt-6">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canSubmit || issue.isPending}>
                {issue.isPending ? <Spinner /> : <Send />}
                {issue.isPending ? 'Issuing…' : 'Issue NFS-e'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function IssueResult({ invoice, retrying, onRetry, onClose }: { invoice: Invoice; retrying: boolean; onRetry: () => void; onClose: () => void }) {
  if (invoice.status === 'issued') {
    return (
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <CheckCircle2 className="size-12 text-emerald-500" />
          <p className="text-lg font-semibold">NFS-e nº {invoice.nNfse} issued</p>
          <p className="text-muted-foreground text-sm">{formatMoney(invoice.valueBrl, 'BRL')}</p>
        </div>
        <DialogFooter className="sm:justify-center">
          <Button variant="outline" asChild>
            <Link to="/invoices/$id/danfse" params={{ id: invoice.id }} target="_blank">
              <FileDown /> DANFSe
            </Link>
          </Button>
          {invoice.chave && (
            <Button variant="outline" asChild>
              <a href={publicLookupUrl(invoice.environment, invoice.chave)} target="_blank" rel="noreferrer">
                <ExternalLink /> Public lookup
              </a>
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link to="/invoices/$id" params={{ id: invoice.id }}>
              Details
            </Link>
          </Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </div>
    )
  }
  const rejected = invoice.status === 'rejected'
  return (
    <div className="space-y-4">
      <Alert variant={rejected ? 'destructive' : 'default'}>
        <AlertTriangle />
        <AlertTitle>{rejected ? 'SEFIN rejected the DPS' : 'No confirmation from SEFIN'}</AlertTitle>
        <AlertDescription>
          {rejected
            ? 'Nothing was issued. Fix the template or settings and retry; the same DPS number is reused.'
            : 'The note may or may not have been issued. Retrying is safe: it checks SEFIN for this DPS before sending again.'}
        </AlertDescription>
      </Alert>
      <ErrorList invoice={invoice} />
      <DialogFooter>
        {invoice.templateId && rejected && (
          <Button variant="outline" asChild>
            <Link to="/templates/$id" params={{ id: invoice.templateId }}>
              Edit template
            </Link>
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button onClick={onRetry} disabled={retrying}>
          {retrying ? <Spinner /> : <RotateCcw />} Retry
        </Button>
      </DialogFooter>
    </div>
  )
}

export function ErrorList({ invoice }: { invoice: Invoice }) {
  if (!invoice.errors.length) return null
  return (
    <ul className="space-y-2 text-sm">
      {invoice.errors.map((e, i) => (
        <li key={i} className="bg-muted/50 rounded-md border p-3">
          {e.codigo && <span className="mr-2 font-mono text-xs font-semibold">{e.codigo}</span>}
          <span className="whitespace-pre-wrap">{e.descricao ?? e.message}</span>
          {e.complemento && <p className="text-muted-foreground mt-1 text-xs">{e.complemento}</p>}
        </li>
      ))}
    </ul>
  )
}
