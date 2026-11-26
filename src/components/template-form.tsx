import { PLACEHOLDERS, renderDescription } from '@shared/description'
import { CURRENCIES, templateSchema, type Template, type TemplateData, type TemplateInput } from '@shared/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useStore } from '@tanstack/react-form'
import { Link, useNavigate } from '@tanstack/react-router'
import { Info, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ClientDialog } from '@/components/client-dialog'
import { useAppForm } from '@/components/form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldDescription, FieldGroup } from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { api, queries, todayInBrazil } from '@/lib/api'

const NEW_TEMPLATE: TemplateInput = {
  name: '',
  clientId: '',
  description: '',
  currency: 'BRL',
  amount: '',
  service: {
    cTribNac: '',
    cTribMun: '',
    cNBS: '',
    infoComplementares: '',
    tpRetISSQN: '1',
    piscofinsCst: '00',
    tpRetPisCofins: '0',
    totTrib: { mode: 'percent', federal: '11.33', estadual: '0', municipal: '' },
    ibscbs: { cIndOp: '', cst: '', cClassTrib: '', indFinal: '0' },
  },
  export: { mode: '1', relationship: '0', resultCountry: '' },
}

function toInput(t?: Template): TemplateInput {
  if (!t) return NEW_TEMPLATE
  const totTrib = t.service.totTrib.mode === 'percent' ? t.service.totTrib : { ...NEW_TEMPLATE.service.totTrib, mode: 'none' as const }
  return {
    name: t.name,
    clientId: t.clientId,
    description: t.description,
    currency: t.currency,
    amount: t.amount,
    service: { ...t.service, totTrib },
    export: t.export ?? NEW_TEMPLATE.export,
  }
}

export function TemplateForm({ template }: { template?: Template }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data: clients } = useSuspenseQuery(queries.clients())
  const [newClient, setNewClient] = useState(false)

  const save = useMutation({
    mutationFn: (data: TemplateData) => (template ? api.updateTemplate(template.id, data) : api.createTemplate(data)),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['templates'] })
      toast.success(template ? 'Template saved' : 'Template created')
      if (!template) navigate({ to: '/templates/$id', params: { id: saved.id } })
    },
  })
  const archive = useMutation({
    mutationFn: () => api.deleteTemplate(template!.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['templates'] })
      toast.success('Template archived')
      navigate({ to: '/templates' })
    },
  })

  const form = useAppForm({
    defaultValues: toInput(template),
    validators: { onChange: templateSchema as never },
    onSubmit: async ({ value }) => {
      await save.mutateAsync(templateSchema.parse(value)).catch(() => undefined)
    },
  })

  const clientId = useStore(form.store, (s) => s.values.clientId)
  const currency = useStore(form.store, (s) => s.values.currency)
  const description = useStore(form.store, (s) => s.values.description)
  const amount = useStore(form.store, (s) => s.values.amount)
  const totMode = useStore(form.store, (s) => s.values.service.totTrib.mode)
  const client = clients.find((c) => c.id === clientId)
  const isExport = client?.kind === 'foreign'

  // Exports must be priced in a foreign currency (comExt/tpMoeda).
  useEffect(() => {
    if (isExport && currency === 'BRL') form.setFieldValue('currency', 'USD')
  }, [isExport, currency, form])

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      className="space-y-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
          <CardDescription>Who you bill, how much, and what the note says.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.AppField name="name">{(f) => <f.TextField label="Template name" placeholder="Monthly – Acme" />}</form.AppField>
              <div className="flex items-end gap-2">
                <form.AppField name="clientId">
                  {(f) => (
                    <f.SelectField
                      label="Client"
                      placeholder={clients.length ? 'Pick a client' : 'Create a client first'}
                      options={clients.map((c) => ({ value: c.id, label: `${c.name}${c.kind === 'foreign' ? ` · ${c.address.country}` : ''}` }))}
                    />
                  )}
                </form.AppField>
                <Button type="button" variant="outline" size="icon" aria-label="New client" onClick={() => setNewClient(true)} className="mb-px shrink-0">
                  <Plus />
                </Button>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.AppField name="currency">
                {(f) => (
                  <f.SelectField
                    label="Currency"
                    options={Object.entries(CURRENCIES)
                      .filter(([code]) => !isExport || code !== 'BRL')
                      .map(([code, c]) => ({ value: code, label: c.label }))}
                    description={isExport ? 'Converted to BRL with the PTAX rate when issuing.' : undefined}
                  />
                )}
              </form.AppField>
              <form.AppField name="amount">{(f) => <f.TextField label={`Amount (${currency})`} inputMode="decimal" placeholder="1000.00" />}</form.AppField>
            </div>
            <div className="space-y-2">
              <form.AppField name="description">
                {(f) => <f.TextareaField label="Description" rows={4} placeholder="Software development services – {{month}} {{ano}}" />}
              </form.AppField>
              <div className="flex flex-wrap gap-1.5">
                {PLACEHOLDERS.map((p) => (
                  <Badge
                    key={p.key}
                    asChild
                    variant="outline"
                    className="hover:bg-muted cursor-pointer font-mono font-normal"
                  >
                    <button type="button" title={p.help} onClick={() => form.setFieldValue('description', `${description}{{${p.key}}}`)}>
                      {`{{${p.key}}}`}
                    </button>
                  </Badge>
                ))}
              </div>
              {description && (
                <FieldDescription className="bg-muted/60 text-foreground rounded-md p-2.5 whitespace-pre-wrap">
                  {renderDescription(description, { competencia: todayInBrazil(), currency, amount: amount || '0', exchangeRate: '5.0000' })}
                </FieldDescription>
              )}
            </div>
            <form.AppField name="service.infoComplementares">
              {(f) => <f.TextareaField label="Additional information" rows={2} description="Optional, printed on the DANFSe (e.g. bank details, contract number)." />}
            </form.AppField>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Service classification</CardTitle>
          <CardDescription>
            Codes from the national list (LC 116) and the NBS. The DANFSe of a note you already issued in the Emissor Nacional is the best source.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-3">
              <form.AppField name="service.cTribNac">{(f) => <f.TextField label="Código de tributação nacional" placeholder="010101" description="6 digits (item.subitem.desdobro)." />}</form.AppField>
              <form.AppField name="service.cTribMun">{(f) => <f.TextField label="Código municipal" placeholder="Leave empty if unused" description="3 digits, only if the city uses it." />}</form.AppField>
              <form.AppField name="service.cNBS">{(f) => <f.TextField label="NBS" placeholder="115022000" description="9 digits." />}</form.AppField>
            </div>
            <IssRateLookup
              codes={() => form.state.values.service}
              onUse={(rate) => form.setFieldValue('service.totTrib.municipal', rate)}
            />
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Taxes</CardTitle>
          <CardDescription>Lucro Presumido. The ISS rate comes from the municipality's parametrization; it is not sent in the DPS.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-3">
              <form.AppField name="service.tpRetISSQN">
                {(f) => (
                  <f.SelectField
                    label="ISS withholding"
                    options={[
                      { value: '1', label: 'Not withheld' },
                      { value: '2', label: 'Withheld by the client' },
                    ]}
                    description={isExport ? 'Exports have no ISS.' : undefined}
                  />
                )}
              </form.AppField>
              <form.AppField name="service.piscofinsCst">
                {(f) => (
                  <f.SelectField
                    label="PIS/COFINS CST"
                    options={[
                      { value: '00', label: '00 · Nenhum' },
                      { value: '01', label: '01 · Tributável (alíquota básica)' },
                      { value: '06', label: '06 · Alíquota zero' },
                      { value: '07', label: '07 · Isenta' },
                      { value: '08', label: '08 · Sem incidência' },
                      { value: '09', label: '09 · Suspensão' },
                    ]}
                  />
                )}
              </form.AppField>
              <form.AppField name="service.tpRetPisCofins">
                {(f) => <f.TextField label="PIS/COFINS/CSLL withholding" description="NT 007 code; 0 = nothing withheld. Empty to omit." maxLength={1} />}
              </form.AppField>
            </div>
            <div className="space-y-3">
              <Label>Approximate tax burden (Lei 12.741/2012)</Label>
              <form.Field name="service.totTrib.mode">
                {(f) => (
                  <RadioGroup value={f.state.value} onValueChange={(v) => f.handleChange(v as 'none' | 'percent')} className="flex gap-6">
                    <Label className="font-normal">
                      <RadioGroupItem value="percent" /> Percentages
                    </Label>
                    <Label className="font-normal">
                      <RadioGroupItem value="none" /> Don't inform (Decreto 8.264/2014)
                    </Label>
                  </RadioGroup>
                )}
              </form.Field>
              {totMode === 'percent' && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <form.AppField name="service.totTrib.federal">
                    {(f) => <f.TextField label="Federal %" inputMode="decimal" description="Presumido: PIS 0.65 + COFINS 3 + IRPJ 4.8 + CSLL 2.88" />}
                  </form.AppField>
                  <form.AppField name="service.totTrib.estadual">{(f) => <f.TextField label="State %" inputMode="decimal" />}</form.AppField>
                  <form.AppField name="service.totTrib.municipal">{(f) => <f.TextField label="Municipal %" inputMode="decimal" description="The service's ISS rate." />}</form.AppField>
                </div>
              )}
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>IBS / CBS (tax reform)</CardTitle>
          <CardDescription>
            Mandatory for Lucro Presumido since 01/10/2026 (01/12/2026 for software services). SEFIN calculates the values; the DPS carries the classification only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-4">
              <form.AppField name="service.ibscbs.cIndOp">{(f) => <f.TextField label="cIndOp" placeholder="6 digits" />}</form.AppField>
              <form.AppField name="service.ibscbs.cst">{(f) => <f.TextField label="CST" placeholder="000" />}</form.AppField>
              <form.AppField name="service.ibscbs.cClassTrib">{(f) => <f.TextField label="cClassTrib" placeholder="000001" />}</form.AppField>
              <form.AppField name="service.ibscbs.indFinal">
                {(f) => (
                  <f.SelectField
                    label="Final consumer use"
                    options={[
                      { value: '0', label: 'No' },
                      { value: '1', label: 'Yes' },
                    ]}
                  />
                )}
              </form.AppField>
            </div>
            <Alert>
              <Info />
              <AlertTitle>Where the codes come from</AlertTitle>
              <AlertDescription>
                <p>
                  The NFS-e <b>Anexo VIII</b> (correlation table) maps each LC 116 item to its NBS, cIndOp and cClassTrib. Domestic taxable services usually use CST 000 /
                  cClassTrib 000001; exports of services are immune (CST 410, e.g. cClassTrib 410027 for services and intangibles). Confirm with your accountant.
                </p>
              </AlertDescription>
            </Alert>
          </FieldGroup>
        </CardContent>
      </Card>

      {isExport && (
        <Card>
          <CardHeader>
            <CardTitle>Export of services</CardTitle>
            <CardDescription>Goes in the comExt group. ISS is not charged on exports (tribISSQN = 3).</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-3">
              <form.AppField name="export.mode">
                {(f) => (
                  <f.SelectField
                    label="Supply mode"
                    options={[
                      { value: '1', label: '1 · Cross-border' },
                      { value: '2', label: '2 · Consumption in Brazil' },
                      { value: '3', label: '3 · Temporary movement of people' },
                      { value: '4', label: '4 · Consumption abroad' },
                    ]}
                  />
                )}
              </form.AppField>
              <form.AppField name="export.relationship">
                {(f) => (
                  <f.SelectField
                    label="Relationship with the client"
                    options={[
                      { value: '0', label: 'None' },
                      { value: '1', label: 'Controlled' },
                      { value: '2', label: 'Controlling' },
                      { value: '3', label: 'Affiliate' },
                      { value: '4', label: 'Head office' },
                      { value: '5', label: 'Branch' },
                      { value: '6', label: 'Other' },
                    ]}
                  />
                )}
              </form.AppField>
              <form.AppField name="export.resultCountry">
                {(f) => <f.TextField label="Country of the result" placeholder={client?.kind === 'foreign' ? client.address.country : 'US'} description="Defaults to the client's country." maxLength={2} />}
              </form.AppField>
            </div>
          </CardContent>
        </Card>
      )}

      {save.error && (
        <Alert variant="destructive">
          <AlertTitle>Could not save</AlertTitle>
          <AlertDescription>{save.error.message}</AlertDescription>
        </Alert>
      )}

      <div className="bg-background/80 sticky bottom-0 -mx-4 flex items-center justify-between gap-2 border-t px-4 py-4 backdrop-blur">
        <div>
          {template && (
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => archive.mutate()} disabled={archive.isPending}>
              <Trash2 /> Archive
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" asChild>
            <Link to="/templates">Cancel</Link>
          </Button>
          <form.AppForm>
            <form.SubmitButton>{template ? 'Save template' : 'Create template'}</form.SubmitButton>
          </form.AppForm>
        </div>
      </div>

      {newClient && <ClientDialog open onOpenChange={setNewClient} onSaved={(c) => form.setFieldValue('clientId', c.id)} />}
    </form>
  )
}

function IssRateLookup({ codes, onUse }: { codes: () => { cTribNac?: string; cTribMun?: string }; onUse: (rate: string) => void }) {
  const lookup = useMutation({
    mutationFn: () => {
      const { cTribNac, cTribMun } = codes()
      return api.aliquota(cTribNac ?? '', cTribMun ?? '')
    },
  })
  const rates = lookup.data?.aliquotas ?? []
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" onClick={() => lookup.mutate()} disabled={lookup.isPending}>
        {lookup.isPending ? <Spinner /> : <Search />} Check ISS rate in the municipality
      </Button>
      {lookup.error && <span className="text-destructive text-sm">{lookup.error.message}</span>}
      {lookup.isSuccess &&
        (rates.length === 0 ? (
          <span className="text-destructive text-sm">The municipality does not administer this code (E0312). Check cTribNac / cTribMun.</span>
        ) : (
          rates.map((r, i) => (
            <span key={i} className="flex items-center gap-2 text-sm">
              <Badge variant="secondary">ISS {r.Aliq ?? '—'}%</Badge>
              {r.Aliq !== undefined && (
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => onUse(String(r.Aliq))}>
                  use as municipal %
                </Button>
              )}
            </span>
          ))
        ))}
    </div>
  )
}
