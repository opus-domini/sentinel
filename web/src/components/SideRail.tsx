import { ChevronsLeft, ChevronsRight, Settings } from 'lucide-react'
import { Link, useRouterState } from '@tanstack/react-router'
import SidebarContextActions from '@/components/sidebar/SidebarContextActions'
import { Button } from '@/components/ui/button'
import { TooltipHelper } from '@/components/TooltipHelper'
import { useViewport } from '@/contexts/ViewportContext'
import { PRIMARY_NAV_ITEMS } from '@/components/layout/primaryNav'
import { cn } from '@/lib/utils'

type SideRailProps = {
  sidebarCollapsed: boolean
  onToggleSidebarCollapsed: () => void
  sidebarToggleAvailable?: boolean
}

export default function SideRail({
  sidebarCollapsed,
  onToggleSidebarCollapsed,
  sidebarToggleAvailable = true,
}: SideRailProps) {
  const { compactLayout } = useViewport()

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const navItemClass = (isActive: boolean) =>
    cn(
      'relative flex h-9 w-full items-center justify-center rounded-md no-underline',
      isActive
        ? 'bg-primary/10 text-primary-text-bright before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
        : 'text-secondary-foreground hover:bg-accent hover:text-foreground',
    )
  const sidebarToggleLabel = sidebarToggleAvailable
    ? sidebarCollapsed
      ? 'Expand sidebar'
      : 'Collapse sidebar'
    : 'Collapse sidebar'
  const sidebarToggle = (
    <Button
      variant="ghost"
      size="icon-lg"
      className="w-full cursor-pointer text-secondary-foreground hover:text-foreground disabled:cursor-not-allowed"
      disabled={!sidebarToggleAvailable}
      onClick={onToggleSidebarCollapsed}
      aria-expanded={sidebarToggleAvailable ? !sidebarCollapsed : undefined}
      aria-label={sidebarToggleLabel}
      aria-description={
        sidebarToggleAvailable ? undefined : 'No sidebar is available on this page.'
      }
    >
      {sidebarToggleAvailable && sidebarCollapsed ? (
        <ChevronsRight className="size-4" />
      ) : (
        <ChevronsLeft className="size-4" />
      )}
    </Button>
  )

  if (compactLayout) {
    return null
  }

  return (
    <aside className="flex w-12 flex-col gap-1 border-r border-border-subtle bg-surface-raised px-1 py-2">
      <nav aria-label="Main navigation" className="flex flex-col gap-1">
        {PRIMARY_NAV_ITEMS.map(({ to, label, Icon }) => {
          const active = pathname === to
          return (
            <TooltipHelper key={to} content={label} side="right">
              <Link
                className={navItemClass(active)}
                to={to}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="size-4" />
              </Link>
            </TooltipHelper>
          )
        })}
      </nav>
      <div className="flex-1" />
      <hr className="w-full border-t border-border-subtle" />
      <SidebarContextActions pathname={pathname} />
      <TooltipHelper content="Settings" side="right">
        <Link
          to="/settings"
          aria-label="Settings"
          aria-current={pathname.startsWith('/settings') ? 'page' : undefined}
          className={navItemClass(pathname.startsWith('/settings'))}
        >
          <Settings className="size-4" aria-hidden="true" />
        </Link>
      </TooltipHelper>
      <TooltipHelper
        content={sidebarToggleAvailable ? sidebarToggleLabel : 'No sidebar on this page'}
        side="right"
      >
        {sidebarToggleAvailable ? (
          sidebarToggle
        ) : (
          <span className="block w-full">{sidebarToggle}</span>
        )}
      </TooltipHelper>
    </aside>
  )
}
