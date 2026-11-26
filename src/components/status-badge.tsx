import type { Environment, InvoiceStatus } from '@shared/schemas'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const STATUS: Record<InvoiceStatus, { label: string; className: string }> = {
  issued: { label: 'Issued', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30' },
  pending: { label: 'Sending', className: 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30' },
  rejected: { label: 'Rejected', className: 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30' },
  error: { label: 'Unconfirmed', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30' },
  cancelled: { label: 'Cancelled', className: 'bg-muted text-muted-foreground line-through' },
}

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const s = STATUS[status]
  return (
    <Badge variant="outline" className={cn('font-medium', s.className)}>
      {s.label}
    </Badge>
  )
}

export function EnvironmentBadge({ environment, className }: { environment: Environment; className?: string }) {
  return environment === 'producao' ? (
    <Badge className={cn('bg-emerald-600 text-white hover:bg-emerald-600', className)}>Produção</Badge>
  ) : (
    <Badge variant="outline" className={cn('border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400', className)}>
      Homologação · test notes
    </Badge>
  )
}
