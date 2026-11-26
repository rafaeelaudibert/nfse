import type { Invoice } from '@shared/schemas'
import { formatMoney } from '@shared/money'
import { useNavigate } from '@tanstack/react-router'
import { StatusBadge } from '@/components/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate } from '@/lib/api'

export function InvoiceTable({ invoices }: { invoices: Invoice[] }) {
  const navigate = useNavigate()
  return (
    <div className="overflow-hidden rounded-xl border">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="w-24">Nº</TableHead>
            <TableHead>Client</TableHead>
            <TableHead className="hidden md:table-cell">Description</TableHead>
            <TableHead className="w-28">Competência</TableHead>
            <TableHead className="text-right">Value</TableHead>
            <TableHead className="w-28">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.map((inv) => (
            <TableRow key={inv.id} className="cursor-pointer" onClick={() => navigate({ to: '/invoices/$id', params: { id: inv.id } })}>
              <TableCell className="font-mono text-xs">{inv.nNfse ?? <span className="text-muted-foreground">DPS {inv.nDps}</span>}</TableCell>
              <TableCell className="font-medium">{inv.clientName}</TableCell>
              <TableCell className="text-muted-foreground hidden max-w-xs truncate md:table-cell">{inv.description}</TableCell>
              <TableCell>{formatDate(inv.competencia)}</TableCell>
              <TableCell className="text-right tabular-nums">
                <div>{formatMoney(inv.valueBrl, 'BRL')}</div>
                {inv.valueForeign && <div className="text-muted-foreground text-xs">{formatMoney(inv.valueForeign, inv.currency)}</div>}
              </TableCell>
              <TableCell>
                <StatusBadge status={inv.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
