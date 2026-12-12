import { useCallback, useMemo } from 'react'
import type { KeyboardEvent } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ChevronRight, X } from 'lucide-react'
import type { ClientRect, DragEndEvent, Modifier } from '@dnd-kit/core'
import type { Transform } from '@dnd-kit/utilities'
import type { SessionLauncher, SessionLifecycle } from '@/types'
import { Button } from '@/components/ui/button'
import SessionLifecycleIndicator from '@/components/SessionLifecycleIndicator'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { useTabStrip } from '@/hooks/useTabStrip'
import { useViewport } from '@/contexts/ViewportContext'
import { cn } from '@/lib/utils'
import { hapticFeedback } from '@/lib/device'
import { TmuxIcon } from '@/components/tmux/TmuxIcon'
import { clampHorizontalDragTransform } from '@/lib/dnd'

type SessionTabsProps = {
  allSessions: Array<string>
  sessionLaunchers: Array<SessionLauncher>
  openTabs: Array<string>
  activeSession: string
  activitySessions?: ReadonlySet<string>
  sessionIcons?: ReadonlyMap<string, string>
  sessionLifecycles?: ReadonlyMap<string, SessionLifecycle>
  onSelect: (session: string) => void
  onClose: (session: string) => void
  onRename?: (session: string) => void
  onKill?: (session: string) => void
  onReorder?: (from: number, to: number) => void
  onCreateSession?: () => void
  onLaunchSessionLauncher?: (launcherID: string) => void
  emptyLabel?: string
}

function canAutoScrollSessionTabs(element: Element): boolean {
  return element instanceof HTMLElement && element.dataset.sentinelSessionTabsScroll === 'true'
}

export function clampSessionTabTransform(
  transform: Transform,
  draggingNodeRect: ClientRect | null,
  scrollableAncestors: Array<Element>,
): Transform {
  return clampHorizontalDragTransform(
    transform,
    draggingNodeRect,
    scrollableAncestors,
    canAutoScrollSessionTabs,
  )
}

const restrictToSessionTabsBounds: Modifier = ({
  draggingNodeRect,
  scrollableAncestors,
  transform,
}) => clampSessionTabTransform(transform, draggingNodeRect, scrollableAncestors)

function SortableTab({
  tabName,
  iconKey,
  lifecycle,
  isActive,
  hasActivity,
  showIcon,
  dragEnabled,
  touchOptimized,
  onSelect,
  onClose,
  onRename,
  onKill,
}: {
  tabName: string
  iconKey: string
  lifecycle?: SessionLifecycle
  isActive: boolean
  hasActivity: boolean
  showIcon: boolean
  dragEnabled: boolean
  touchOptimized: boolean
  onSelect: () => void
  onClose: () => void
  onRename?: () => void
  onKill?: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tabName,
  })

  const style = {
    transform: dragEnabled ? CSS.Transform.toString(transform) : undefined,
    transition: dragEnabled ? transition : undefined,
    opacity: dragEnabled && isDragging ? 0.5 : undefined,
    zIndex: dragEnabled && isDragging ? 10 : undefined,
    touchAction: dragEnabled ? undefined : ('pan-x pinch-zoom' as const),
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.repeat) return
    if (dragEnabled && event.code === 'Space') {
      listeners?.onKeyDown?.(event)
      return
    }
    if (isDragging) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect()
    }
  }

  const iconClassName = cn(
    'size-3.5 shrink-0',
    isActive
      ? 'text-primary'
      : hasActivity
        ? 'text-activity-foreground'
        : 'text-secondary-foreground',
  )

  const lifecycleLabel = lifecycle ? ', ephemeral MCP session' : ''
  const tabContent = (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'inline-flex h-full min-w-[110px] max-w-[220px] cursor-pointer select-none items-center gap-1.5 border-r border-border-subtle px-2 text-[12px]/none',
        isActive
          ? 'bg-surface-active text-foreground'
          : 'bg-surface-elevated text-secondary-foreground hover:bg-surface-active',
      )}
      {...(dragEnabled ? attributes : {})}
      {...(dragEnabled ? listeners : {})}
      onMouseDown={(event) => {
        event.preventDefault()
      }}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      role="tab"
      aria-selected={isActive}
      data-active-tab={isActive}
      aria-label={`${tabName}${hasActivity ? ', unread activity' : ''}${lifecycleLabel}`}
      tabIndex={0}
    >
      {showIcon && <TmuxIcon iconKey={iconKey} className={iconClassName} />}
      {lifecycle && <SessionLifecycleIndicator lifecycle={lifecycle} className="size-3.5" />}
      <span className="min-w-0 truncate pt-[5px] pr-2 leading-none">{tabName}</span>
      {!touchOptimized && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto h-5 w-5 min-w-0 p-1 text-muted-foreground hover:text-foreground"
          onClick={(event) => {
            event.stopPropagation()
            onClose()
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.repeat) event.preventDefault()
          }}
          aria-label={`Close ${tabName} tab`}
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      )}
    </div>
  )

  if (!onRename && !onKill && !touchOptimized) {
    return tabContent
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{tabContent}</ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        {onRename && (
          <ContextMenuItem
            onSelect={(event) => {
              event.preventDefault()
              onRename()
            }}
          >
            Rename session
          </ContextMenuItem>
        )}
        {onRename && onKill && <ContextMenuSeparator />}
        {onKill && (
          <ContextMenuItem
            className="text-destructive-foreground focus:text-destructive-foreground"
            onSelect={(event) => {
              event.preventDefault()
              onKill()
            }}
          >
            Kill session
          </ContextMenuItem>
        )}
        {touchOptimized && (onRename || onKill) && <ContextMenuSeparator />}
        {touchOptimized && (
          <ContextMenuItem
            className="text-destructive-foreground focus:text-destructive-foreground"
            onSelect={(event) => {
              event.preventDefault()
              onClose()
            }}
          >
            Close tab
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

export default function SessionTabs({
  allSessions,
  sessionLaunchers,
  openTabs,
  activeSession,
  activitySessions,
  sessionIcons,
  sessionLifecycles,
  onSelect,
  onClose,
  onRename,
  onKill,
  onReorder,
  onCreateSession,
  onLaunchSessionLauncher,
  emptyLabel = 'No open sessions',
}: SessionTabsProps) {
  const { compactLayout, touchOptimized } = useViewport()
  const stripRef = useTabStrip(activeSession, JSON.stringify(openTabs))
  const dragEnabled = !touchOptimized && !!onReorder && openTabs.length > 1
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] },
    }),
  )
  const closedSessions = useMemo(() => {
    const openSessionNames = new Set(openTabs)
    return allSessions.filter((session) => !openSessionNames.has(session))
  }, [allSessions, openTabs])

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id || !onReorder) return

      const from = openTabs.indexOf(active.id as string)
      const to = openTabs.indexOf(over.id as string)
      if (from === -1 || to === -1) return

      hapticFeedback()
      onReorder(from, to)
    },
    [onReorder, openTabs],
  )

  return (
    <div
      role="tablist"
      aria-label="Session tabs"
      className="no-scrollbar flex items-stretch overflow-x-auto overflow-y-hidden border-b border-border bg-surface-sunken"
      ref={stripRef}
      data-sentinel-session-tabs-scroll="true"
      style={{
        overscrollBehaviorX: 'contain',
        overscrollBehaviorY: 'none',
      }}
    >
      {openTabs.length === 0 && (
        <div className="inline-flex h-full min-w-[120px] items-center border-r border-border-subtle bg-surface-elevated px-2 text-[12px] text-secondary-foreground">
          {emptyLabel}
        </div>
      )}

      {openTabs.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToSessionTabsBounds]}
          autoScroll={{
            enabled: true,
            canScroll: canAutoScrollSessionTabs,
            layoutShiftCompensation: { x: true, y: false },
          }}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={openTabs} strategy={horizontalListSortingStrategy}>
            {openTabs.map((tabName) => (
              <SortableTab
                key={tabName}
                tabName={tabName}
                iconKey={sessionIcons?.get(tabName) ?? ''}
                lifecycle={sessionLifecycles?.get(tabName)}
                isActive={tabName === activeSession}
                hasActivity={tabName !== activeSession && (activitySessions?.has(tabName) ?? false)}
                showIcon={!compactLayout}
                dragEnabled={dragEnabled}
                touchOptimized={touchOptimized}
                onSelect={() => onSelect(tabName)}
                onClose={() => onClose(tabName)}
                onRename={onRename ? () => onRename(tabName) : undefined}
                onKill={onKill ? () => onKill(tabName) : undefined}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            aria-label="Session tab bar actions"
            className="h-full min-w-0 flex-1"
            data-sentinel-session-tabs-empty-space="true"
          />
        </ContextMenuTrigger>
        <ContextMenuContent className="w-48">
          <ContextMenuItem onSelect={onCreateSession} disabled={!onCreateSession}>
            New session
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger
              className="flex items-center gap-2"
              disabled={!onLaunchSessionLauncher || sessionLaunchers.length === 0}
            >
              <span className="flex-1">Launch</span>
              <ChevronRight className="size-3 text-muted-foreground" />
            </ContextMenuSubTrigger>
            {sessionLaunchers.length > 0 && (
              <ContextMenuSubContent className="max-h-80 w-52 overflow-y-auto">
                {sessionLaunchers.map((launcher) => {
                  return (
                    <ContextMenuItem
                      key={launcher.id}
                      className="flex items-center gap-2"
                      onSelect={() => onLaunchSessionLauncher?.(launcher.id)}
                    >
                      <TmuxIcon
                        iconKey={launcher.icon}
                        className="size-3.5 shrink-0 text-secondary-foreground"
                      />
                      <span className="min-w-0 truncate">{launcher.name}</span>
                    </ContextMenuItem>
                  )
                })}
              </ContextMenuSubContent>
            )}
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuSub>
            <ContextMenuSubTrigger
              className="flex items-center gap-2"
              disabled={closedSessions.length === 0}
            >
              <span className="flex-1">Open session</span>
              <ChevronRight className="size-3 text-muted-foreground" />
            </ContextMenuSubTrigger>
            {closedSessions.length > 0 && (
              <ContextMenuSubContent className="max-h-80 w-52 overflow-y-auto">
                {closedSessions.map((session) => {
                  return (
                    <ContextMenuItem
                      key={session}
                      className="flex items-center gap-2"
                      onSelect={() => onSelect(session)}
                    >
                      <TmuxIcon
                        iconKey={sessionIcons?.get(session) ?? ''}
                        className="size-3.5 shrink-0 text-secondary-foreground"
                      />
                      <span className="min-w-0 truncate">{session}</span>
                    </ContextMenuItem>
                  )
                })}
              </ContextMenuSubContent>
            )}
          </ContextMenuSub>
        </ContextMenuContent>
      </ContextMenu>
    </div>
  )
}
