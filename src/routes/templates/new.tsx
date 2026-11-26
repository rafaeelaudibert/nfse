import { createFileRoute } from '@tanstack/react-router'
import { PageHeader } from '@/components/page-header'
import { TemplateForm } from '@/components/template-form'
import { queries } from '@/lib/api'

export const Route = createFileRoute('/templates/new')({
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(queries.clients()),
  component: () => (
    <>
      <PageHeader title="New template" />
      <TemplateForm />
    </>
  ),
})
