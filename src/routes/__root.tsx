import type { QueryClient } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { createRootRouteWithContext, Link, Outlet } from '@tanstack/react-router'
import { FileText, LayoutTemplate, Moon, Receipt, Settings, Sun, Users } from 'lucide-react'
import { useTheme } from 'next-themes'
import { EnvironmentBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { queries } from '@/lib/api'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
  notFoundComponent: () => <p className="text-muted-foreground py-24 text-center">Page not found.</p>,
})

const NAV = [
  { to: '/', label: 'Issue', icon: Receipt },
  { to: '/invoices', label: 'Invoices', icon: FileText },
  { to: '/templates', label: 'Templates', icon: LayoutTemplate },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const

function RootLayout() {
  const { data: status } = useQuery(queries.status())
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <div className="bg-background min-h-svh">
      <header className="bg-background/80 sticky top-0 z-40 border-b backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <span className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-md text-xs font-bold">NF</span>
            <span className="hidden sm:inline">NFS-e</span>
          </Link>
          <nav className="flex items-center gap-1 overflow-x-auto">
            {NAV.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === '/' }}
                className="text-muted-foreground hover:text-foreground hover:bg-muted data-[status=active]:bg-muted data-[status=active]:text-foreground flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors"
              >
                <Icon className="size-4" />
                <span className="hidden md:inline">{label}</span>
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {status && <EnvironmentBadge environment={status.environment} />}
            {status?.user && <span className="text-muted-foreground hidden text-xs lg:inline">{status.user}</span>}
            <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
              {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  )
}
