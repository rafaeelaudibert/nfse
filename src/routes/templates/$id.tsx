import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { PageHeader } from '@/components/page-header'
import { TemplateForm } from '@/components/template-form'
import { queries } from '@/lib/api'

export const Route = createFileRoute('/templates/$id')({
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([queryClient.ensureQueryData(queries.template(params.id)), queryClient.ensureQueryData(queries.clients())]),
  component: EditTemplate,
})

function EditTemplate() {
  const { id } = Route.useParams()
  const { data: template } = useSuspenseQuery(queries.template(id))
  return (
    <>
      <PageHeader title={template.name} description="Changes apply to the next invoices only." />
      <TemplateForm key={template.updatedAt} template={template} />
    </>
  )
}
