import { clientSchema, type Client, type ClientData } from '@shared/schemas'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useStore } from '@tanstack/react-form'
import { toast } from 'sonner'
import { useAppForm } from '@/components/form'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'

// One address object serves both kinds: country…district abroad, cep/municipio + street… in Brazil.
const EMPTY_ADDRESS = { country: '', postalCode: '', city: '', region: '', street: '', number: '', complement: '', district: '', cep: '', municipio: '' }

/** The form keeps every field; a Brazilian client without an address sends `address: null`. */
const formSchema = z
  .any()
  .transform((v: ClientFormValues): unknown => (v.kind === 'br' && !v.hasAddress ? { ...v, address: null } : v))
  .pipe(clientSchema)

interface ClientFormValues {
  kind: 'br' | 'foreign'
  name: string
  email: string
  document: string
  inscricaoMunicipal: string
  nif: string
  noNifReason: '' | '1' | '2'
  hasAddress: boolean
  address: typeof EMPTY_ADDRESS
}

function defaults(client?: Client): ClientFormValues {
  return {
    kind: client?.kind ?? 'br',
    name: client?.name ?? '',
    email: client?.email ?? '',
    document: client?.kind === 'br' ? client.document : '',
    inscricaoMunicipal: client?.kind === 'br' ? client.inscricaoMunicipal : '',
    nif: client?.kind === 'foreign' ? client.nif : '',
    noNifReason: client?.kind === 'foreign' ? client.noNifReason : '',
    hasAddress: client?.kind === 'br' && client.address !== null,
    address: { ...EMPTY_ADDRESS, ...client?.address },
  }
}

export function ClientDialog({
  client,
  open,
  onOpenChange,
  onSaved,
}: {
  client?: Client
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (client: Client) => void
}) {
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: (data: ClientData) => (client ? api.updateClient(client.id, data) : api.createClient(data)),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['clients'] })
      toast.success(client ? 'Client updated' : 'Client created')
      onSaved?.(saved)
      onOpenChange(false)
    },
  })
  const form = useAppForm({
    defaultValues: defaults(client),
    validators: { onChange: formSchema as never },
    onSubmit: async ({ value }) => {
      await save.mutateAsync(formSchema.parse(value)).catch(() => undefined)
    },
  })
  const kind = useStore(form.store, (s) => s.values.kind)
  const hasAddress = useStore(form.store, (s) => s.values.hasAddress)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{client ? 'Edit client' : 'New client'}</DialogTitle>
          <DialogDescription>The tomador of the service.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.Field name="kind">
              {(f) => (
                <Tabs value={f.state.value} onValueChange={(v) => f.handleChange(v as 'br' | 'foreign')}>
                  <TabsList className="w-full">
                    <TabsTrigger value="br">Brazil (CPF/CNPJ)</TabsTrigger>
                    <TabsTrigger value="foreign">Abroad (export)</TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
            </form.Field>
            <form.AppField name="name">{(f) => <f.TextField label="Name" autoFocus />}</form.AppField>
            {kind === 'br' ? (
              <>
              <div className="grid gap-4 sm:grid-cols-2">
                <form.AppField name="document">{(f) => <f.TextField label="CPF / CNPJ" inputMode="numeric" />}</form.AppField>
                <form.AppField name="inscricaoMunicipal">{(f) => <f.TextField label="Inscrição municipal" description="Optional." />}</form.AppField>
              </div>
              <form.Field name="hasAddress">
                {(f) => (
                  <Field orientation="horizontal">
                    <Switch id="hasAddress" checked={f.state.value} onCheckedChange={(v) => f.handleChange(v)} />
                    <FieldLabel htmlFor="hasAddress" className="font-normal">
                      Address — required when this client withholds the ISS
                    </FieldLabel>
                  </Field>
                )}
              </form.Field>
              {hasAddress && (
                <div className="grid gap-4 sm:grid-cols-6">
                  <form.AppField name="address.street">{(f) => <f.TextField label="Street" className="sm:col-span-4" />}</form.AppField>
                  <form.AppField name="address.number">{(f) => <f.TextField label="Number" className="sm:col-span-2" />}</form.AppField>
                  <form.AppField name="address.complement">{(f) => <f.TextField label="Complement" className="sm:col-span-3" />}</form.AppField>
                  <form.AppField name="address.district">{(f) => <f.TextField label="District (bairro)" className="sm:col-span-3" />}</form.AppField>
                  <form.AppField name="address.cep">{(f) => <f.TextField label="CEP" inputMode="numeric" className="sm:col-span-3" />}</form.AppField>
                  <form.AppField name="address.municipio">
                    {(f) => <f.TextField label="Municipality (IBGE)" placeholder="4314902" inputMode="numeric" className="sm:col-span-3" />}
                  </form.AppField>
                </div>
              )}
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <form.AppField name="nif">{(f) => <f.TextField label="Tax ID (NIF)" description="EIN, VAT number…" />}</form.AppField>
                  <form.AppField name="noNifReason">
                    {(f) => (
                      <f.SelectField
                        label="No tax ID?"
                        options={[
                          { value: '', label: 'Has a tax ID' },
                          { value: '1', label: '1 · Exempt from NIF' },
                          { value: '2', label: '2 · NIF not required' },
                        ]}
                      />
                    )}
                  </form.AppField>
                </div>
                <FieldSet>
                  <FieldLegend variant="label">Address abroad</FieldLegend>
                  <div className="grid gap-4 sm:grid-cols-6">
                    <form.AppField name="address.street">{(f) => <f.TextField label="Street" className="sm:col-span-4" />}</form.AppField>
                    <form.AppField name="address.number">{(f) => <f.TextField label="Number" className="sm:col-span-2" />}</form.AppField>
                    <form.AppField name="address.complement">{(f) => <f.TextField label="Complement" className="sm:col-span-3" />}</form.AppField>
                    <form.AppField name="address.district">{(f) => <f.TextField label="District" description="Defaults to the city." className="sm:col-span-3" />}</form.AppField>
                    <form.AppField name="address.city">{(f) => <f.TextField label="City" className="sm:col-span-3" />}</form.AppField>
                    <form.AppField name="address.region">{(f) => <f.TextField label="State / region" className="sm:col-span-3" />}</form.AppField>
                    <form.AppField name="address.postalCode">{(f) => <f.TextField label="Postal code" className="sm:col-span-3" />}</form.AppField>
                    <form.AppField name="address.country">
                      {(f) => <f.TextField label="Country (ISO)" placeholder="US" maxLength={2} className="sm:col-span-3" />}
                    </form.AppField>
                  </div>
                </FieldSet>
              </>
            )}
            <form.AppField name="email">{(f) => <f.TextField label="Email" type="email" description="Optional." />}</form.AppField>
            {save.error && (
              <Alert variant="destructive">
                <AlertDescription>{save.error.message}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <form.AppForm>
              <form.SubmitButton>{client ? 'Save' : 'Create client'}</form.SubmitButton>
            </form.AppForm>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
