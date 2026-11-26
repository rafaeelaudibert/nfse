import { PORTO_ALEGRE, settingsSchema, type SettingsInput } from '@shared/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { BadgeCheck, Building2, KeyRound, Search, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { useAppForm } from '@/components/form'
import { PageHeader } from '@/components/page-header'
import { EnvironmentBadge } from '@/components/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldGroup } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { api, formatDate, queries } from '@/lib/api'

export const Route = createFileRoute('/settings')({
  loader: ({ context: { queryClient } }) => Promise.all([queryClient.ensureQueryData(queries.settings()), queryClient.ensureQueryData(queries.status())]),
  component: SettingsPage,
})

const DEFAULTS: SettingsInput = {
  name: '',
  cnpj: '',
  municipio: PORTO_ALEGRE,
  inscricaoMunicipal: '',
  regEspTrib: 0,
  serie: 1,
  firstDps: 1,
  exchangeRateType: 'compra',
}

function SettingsPage() {
  const qc = useQueryClient()
  const { data: settings } = useSuspenseQuery(queries.settings())
  const { data: status } = useSuspenseQuery(queries.status())
  const save = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: (s) => {
      qc.setQueryData(['settings'], s)
      qc.invalidateQueries({ queryKey: ['status'] })
      toast.success('Settings saved')
    },
  })
  const form = useAppForm({
    defaultValues: { ...DEFAULTS, ...settings } as SettingsInput,
    validators: { onChange: settingsSchema as never },
    onSubmit: async ({ value }) => {
      await save.mutateAsync(settingsSchema.parse(value)).catch(() => undefined)
    },
  })

  return (
    <>
      <PageHeader title="Settings" description="The issuer (prestador) and how notes are numbered." />
      <div className="grid gap-6 lg:grid-cols-3">
        <form
          className="lg:col-span-2"
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="size-5" /> Issuer
              </CardTitle>
              <CardDescription>Lucro Presumido (não optante pelo Simples Nacional). Name and address come from SEFIN's register, not from here.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <div className="grid gap-4 sm:grid-cols-2">
                  <form.AppField name="name">{(f) => <f.TextField label="Company name" description="For this app only." />}</form.AppField>
                  <form.AppField name="cnpj">{(f) => <f.TextField label="CNPJ" inputMode="numeric" placeholder="00.000.000/0000-00" />}</form.AppField>
                  <form.AppField name="municipio">{(f) => <f.TextField label="Municipality (IBGE)" description="Porto Alegre = 4314902." />}</form.AppField>
                  <form.AppField name="inscricaoMunicipal">
                    {(f) => (
                      <f.TextField
                        label="Inscrição municipal"
                        description="Only if the city registered you in the national register (CNC): missing → E0116, unexpected → E0120."
                      />
                    )}
                  </form.AppField>
                  <form.AppField name="regEspTrib">
                    {(f) => (
                      <f.SelectField
                        label="Special ISS regime"
                        options={[
                          { value: '0', label: '0 · None' },
                          { value: '1', label: '1 · Ato cooperado' },
                          { value: '2', label: '2 · Estimativa' },
                          { value: '3', label: '3 · Microempresa municipal' },
                          { value: '4', label: '4 · Notário ou registrador' },
                          { value: '5', label: '5 · Profissional autônomo' },
                          { value: '6', label: '6 · Sociedade de profissionais' },
                        ]}
                      />
                    )}
                  </form.AppField>
                  <form.AppField name="exchangeRateType">
                    {(f) => (
                      <f.SelectField
                        label="PTAX rate for exports"
                        options={[
                          { value: 'compra', label: 'Compra (buy)' },
                          { value: 'venda', label: 'Venda (sell)' },
                        ]}
                        description="Closing rate of the previous business day."
                      />
                    )}
                  </form.AppField>
                  <form.AppField name="serie">{(f) => <f.TextField label="DPS series" inputMode="numeric" description="1–49999 is reserved for API issuers." />}</form.AppField>
                  <form.AppField name="firstDps">
                    {(f) => <f.TextField label="First DPS number" inputMode="numeric" description="Used only when the series has no counter yet." />}
                  </form.AppField>
                </div>
                {save.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{save.error.message}</AlertDescription>
                  </Alert>
                )}
              </FieldGroup>
            </CardContent>
            <CardFooter className="justify-end">
              <form.AppForm>
                <form.SubmitButton>Save settings</form.SubmitButton>
              </form.AppForm>
            </CardFooter>
          </Card>
        </form>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Environment</CardTitle>
              <CardDescription>
                Set by <code className="text-xs">NFSE_ENVIRONMENT</code> in <code className="text-xs">.env</code> (restart after changing it).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <EnvironmentBadge environment={status.environment} />
              <p className="text-muted-foreground">
                {status.environment === 'producao'
                  ? 'Notes issued here are real fiscal documents.'
                  : 'Notes go to Produção Restrita and have no fiscal value. Switch to “producao” when ready.'}
              </p>
            </CardContent>
          </Card>
          <CertificateCard />
          <ConvenioCard />
        </div>
      </div>
    </>
  )
}

function CertificateCard() {
  const check = useMutation({ mutationFn: api.certificate })
  const cert = check.data
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-5" /> A1 certificate
        </CardTitle>
        <CardDescription>
          Read from <code className="text-xs">CERT_PATH</code> / <code className="text-xs">CERT_PASSWORD</code> in <code className="text-xs">.env</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {cert?.ok === true && (
          <Alert>
            {cert.matchesIssuer === false ? <ShieldAlert /> : <BadgeCheck />}
            <AlertTitle>{cert.holder}</AlertTitle>
            <AlertDescription>
              <p>Valid until {formatDate(cert.notAfter)}</p>
              {cert.matchesIssuer === false && <p className="text-destructive">Its CNPJ ({cert.cnpj}) differs from the issuer's.</p>}
            </AlertDescription>
          </Alert>
        )}
        {cert?.ok === false && (
          <Alert variant="destructive">
            <AlertTitle>Could not open the certificate</AlertTitle>
            <AlertDescription>{cert.error}</AlertDescription>
          </Alert>
        )}
        {check.error && <p className="text-destructive">{check.error.message}</p>}
      </CardContent>
      <CardFooter>
        <Button variant="outline" onClick={() => check.mutate()} disabled={check.isPending}>
          {check.isPending ? <Spinner /> : <KeyRound />} Check certificate
        </Button>
      </CardFooter>
    </Card>
  )
}

function ConvenioCard() {
  const check = useMutation({ mutationFn: api.convenio })
  const c = check.data?.convenio as Record<string, unknown> | null | undefined
  return (
    <Card>
      <CardHeader>
        <CardTitle>Municipality</CardTitle>
        <CardDescription>Whether the city is on the national system (ADN parametrization).</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {check.isSuccess &&
          (c ? (
            <p>
              {c.aderenteAmbienteNacional === 1 ? '✅ Adherent to the national environment.' : '⚠️ Not adherent to the national environment.'}
              {c.aderenteEmissorNacional !== undefined && <> Emissor nacional: {c.aderenteEmissorNacional === 1 ? 'yes' : 'no'}.</>}
            </p>
          ) : (
            <p className="text-destructive">No agreement found for this municipality.</p>
          ))}
        {check.error && <p className="text-destructive">{check.error.message}</p>}
      </CardContent>
      <CardFooter>
        <Button variant="outline" onClick={() => check.mutate()} disabled={check.isPending}>
          {check.isPending ? <Spinner /> : <Search />} Check
        </Button>
      </CardFooter>
    </Card>
  )
}
