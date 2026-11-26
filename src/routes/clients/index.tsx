import type { Client } from '@shared/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Globe2, MoreHorizontal, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ClientDialog } from '@/components/client-dialog'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, queries } from '@/lib/api'

export const Route = createFileRoute('/clients/')({
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(queries.clients()),
  component: Clients,
})

const formatDoc = (d: string) =>
  d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')

function Clients() {
  const qc = useQueryClient()
  const { data: clients } = useSuspenseQuery(queries.clients())
  const [editing, setEditing] = useState<Client | 'new' | null>(null)
  const remove = useMutation({
    mutationFn: api.deleteClient,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clients'] })
      toast.success('Client archived')
    },
  })

  return (
    <>
      <PageHeader
        title="Clients"
        description="Tomadores in Brazil and abroad."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> New client
          </Button>
        }
      />
      {clients.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users />
            </EmptyMedia>
            <EmptyTitle>No clients yet</EmptyTitle>
            <EmptyDescription>Add the companies you invoice, in Brazil or abroad.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setEditing('new')}>
              <Plus /> New client
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Document</TableHead>
                <TableHead className="hidden md:table-cell">Email</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-2">
                      {c.name}
                      {c.kind === 'foreign' && (
                        <Badge variant="secondary">
                          <Globe2 /> {c.address.country}
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {c.kind === 'br' ? formatDoc(c.document) : c.nif || (c.noNifReason === '1' ? 'NIF exempt' : 'NIF not required')}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell">{c.email || '—'}</TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Actions">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(c)}>
                          <Pencil /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={() => remove.mutate(c.id)}>
                          <Trash2 /> Archive
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {editing && (
        <ClientDialog key={editing === 'new' ? 'new' : editing.id} client={editing === 'new' ? undefined : editing} open onOpenChange={(o) => !o && setEditing(null)} />
      )}
    </>
  )
}
