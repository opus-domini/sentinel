import { ArrowLeftRight, ArrowUpDown, Plus, X } from 'lucide-react'
import { useCallback, useMemo, useRef } from 'react'
import type { PaneInfo } from '@/types'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { TooltipHelper } from '@/components/TooltipHelper'
import { isPendingSplitPaneID } from '@/lib/tmuxInspectorOptimistic'
import { cn } from '@/lib/utils'
import { useTabStrip } from '@/hooks/useTabStrip'
import { useViewport } from '@/contexts/ViewportContext'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

type PaneStripProps = {
  targetPending?: boolean
  windowsLocked: boolean
  hasActiveSession: boolean
  inspectorLoading: boolean
  inspectorError: string
  panes: Array<PaneInfo>
  activeWindowIndex: number | null
  activePaneID: string | null
  onSelectPane: (paneID: string) => void
  onClosePane: (paneID: string) => void
  onRenamePane: (paneInfo: PaneInfo) => void
  onSplitPaneVertical: () => void
  onSplitPaneHorizontal: () => void
}

type PaneStripTouchState = {
  id: number
  startX: number
  startY: number
  startScrollLeft: number
  axis: 'unknown' | 'x' | 'y'
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parsePendingSplitSlot(paneID: string): number {
  const parts = asText(paneID).trim().split(':')
  const rawSlot = parts.at(-1) ?? ''
  const slot = Number.parseInt(rawSlot, 10)
  if (!Number.isFinite(slot) || slot < 0) {
    return Number.MAX_SAFE_INTEGER
  }
  return slot
}

function parsePaneIDOrder(paneID: string): number | null {
  const trimmed = asText(paneID).trim()
  if (!trimmed.startsWith('%')) return null
  const raw = trimmed.slice(1)
  if (raw === '') return null
  const numeric = Number.parseInt(raw, 10)
  if (!Number.isFinite(numeric) || numeric < 0) return null
  return numeric
}

function findTouchByID(touches: TouchList, id: number): Touch | null {
  for (const touch of Array.from(touches)) {
    if (touch.identifier === id) {
      return touch
    }
  }
  return null
}

export default function PaneStrip({
  targetPending = false,
  windowsLocked,
  hasActiveSession,
  inspectorLoading,
  inspectorError,
  panes,
  activeWindowIndex,
  activePaneID,
  onSelectPane,
  onClosePane,
  onRenamePane,
  onSplitPaneVertical,
  onSplitPaneHorizontal,
}: PaneStripProps) {
  const { touchOptimized: isMobile } = useViewport()

  const touchStateRef = useRef<PaneStripTouchState | null>(null)
  const sortedPanes = useMemo(
    () =>
      [...panes].sort((left, right) => {
        if (left.windowIndex !== right.windowIndex) {
          return left.windowIndex - right.windowIndex
        }
        const leftPending = isPendingSplitPaneID(left.paneId)
        const rightPending = isPendingSplitPaneID(right.paneId)
        if (leftPending !== rightPending) {
          return leftPending ? 1 : -1
        }
        if (leftPending && rightPending) {
          return parsePendingSplitSlot(left.paneId) - parsePendingSplitSlot(right.paneId)
        }
        const leftIDOrder = parsePaneIDOrder(left.paneId)
        const rightIDOrder = parsePaneIDOrder(right.paneId)
        if (leftIDOrder !== null && rightIDOrder !== null && leftIDOrder !== rightIDOrder) {
          return leftIDOrder - rightIDOrder
        }
        return left.paneIndex - right.paneIndex
      }),
    [panes],
  )
  const visiblePanes =
    activeWindowIndex === null
      ? []
      : sortedPanes.filter((paneInfo) => paneInfo.windowIndex === activeWindowIndex)
  const stripClass =
    'no-scrollbar flex min-h-[24px] items-center gap-1.5 overflow-x-auto overflow-y-hidden'
  const hasRenderablePanes = visiblePanes.length > 0
  const closeAllowed =
    !windowsLocked || visiblePanes.filter((p) => !isPendingSplitPaneID(asText(p.paneId))).length > 1

  const reveal = useTabStrip(activePaneID, visiblePanes.map((p) => p.paneId).join(','))
  const stripRef = useCallback(
    (strip: HTMLDivElement | null) => {
      const cleanup = reveal(strip)
      if (!strip) {
        return
      }

      const onTouchStart = (event: TouchEvent) => {
        if (event.touches.length !== 1) {
          touchStateRef.current = null
          return
        }

        const touch = event.touches[0]
        touchStateRef.current = {
          id: touch.identifier,
          startX: touch.clientX,
          startY: touch.clientY,
          startScrollLeft: strip.scrollLeft,
          axis: 'unknown',
        }
      }

      const onTouchMove = (event: TouchEvent) => {
        if (event.touches.length !== 1) {
          touchStateRef.current = null
          return
        }
        const state = touchStateRef.current
        if (!state) return

        const touch = findTouchByID(event.touches, state.id)
        if (!touch) return

        const dx = touch.clientX - state.startX
        const dy = touch.clientY - state.startY
        if (state.axis === 'unknown') {
          if (Math.abs(dx) < 3 && Math.abs(dy) < 3) {
            return
          }
          state.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
        }

        // Never let vertical gestures on pane strip bubble into terminal/page scroll.
        if (state.axis === 'y') {
          event.preventDefault()
          event.stopPropagation()
          return
        }

        event.preventDefault()
        strip.scrollLeft = state.startScrollLeft - dx
      }

      const onTouchEnd = (event: TouchEvent) => {
        const state = touchStateRef.current
        if (!state) return
        if (findTouchByID(event.touches, state.id) === null) {
          touchStateRef.current = null
        }
      }

      const onTouchCancel = () => {
        touchStateRef.current = null
      }

      strip.addEventListener('touchstart', onTouchStart, {
        passive: true,
        capture: true,
      })
      strip.addEventListener('touchmove', onTouchMove, {
        passive: false,
        capture: true,
      })
      strip.addEventListener('touchend', onTouchEnd, {
        passive: true,
        capture: true,
      })
      strip.addEventListener('touchcancel', onTouchCancel, {
        passive: true,
        capture: true,
      })

      return () => {
        cleanup?.()
        touchStateRef.current = null
        strip.removeEventListener('touchstart', onTouchStart, true)
        strip.removeEventListener('touchmove', onTouchMove, true)
        strip.removeEventListener('touchend', onTouchEnd, true)
        strip.removeEventListener('touchcancel', onTouchCancel, true)
      }
    },
    [reveal],
  )

  if (!hasActiveSession) {
    return (
      <div className={stripClass}>
        <span className="truncate">Select and attach a session to inspect panes.</span>
      </div>
    )
  }
  if (inspectorLoading && !hasRenderablePanes) {
    return (
      <div className={stripClass} aria-busy="true" aria-live="polite">
        <div className="h-5 w-5 shrink-0 rounded border border-border-subtle bg-surface-elevated motion-safe:animate-pulse" />
        <div className="h-5 w-5 shrink-0 rounded border border-border-subtle bg-surface-elevated motion-safe:animate-pulse" />
        <div className="h-5 w-20 shrink-0 rounded border border-border-subtle bg-surface-elevated motion-safe:animate-pulse" />
        <div className="h-5 w-24 shrink-0 rounded border border-border-subtle bg-surface-elevated motion-safe:animate-pulse" />
        <span className="sr-only">Loading panes</span>
      </div>
    )
  }
  if (inspectorError && !hasRenderablePanes) {
    return (
      <div className={stripClass}>
        <span className="truncate text-destructive-foreground">{inspectorError}</span>
      </div>
    )
  }

  return (
    <div
      ref={stripRef}
      className={stripClass}
      data-sentinel-touch-lock
      data-sentinel-pane-strip-scroll="true"
      style={{
        touchAction: 'pinch-zoom',
        overscrollBehaviorX: 'contain',
        overscrollBehaviorY: 'none',
      }}
    >
      {isMobile ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="xs"
              className="h-5 shrink-0 px-1.5"
              aria-label="Create pane"
              disabled={targetPending || visiblePanes.length === 0}
            >
              <Plus className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuItem onSelect={onSplitPaneVertical}>
              <ArrowLeftRight className="size-4" />
              Split vertical
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onSplitPaneHorizontal}>
              <ArrowUpDown className="size-4" />
              Split horizontal
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <>
          <TooltipHelper content="Split vertical (left/right)">
            <Button
              variant="outline"
              size="icon-xs"
              onClick={onSplitPaneVertical}
              aria-label="Split vertical"
              disabled={targetPending || visiblePanes.length === 0}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </Button>
          </TooltipHelper>
          <TooltipHelper content="Split horizontal (top/bottom)">
            <Button
              variant="outline"
              size="icon-xs"
              onClick={onSplitPaneHorizontal}
              aria-label="Split horizontal"
              disabled={targetPending || visiblePanes.length === 0}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </Button>
          </TooltipHelper>
        </>
      )}

      {visiblePanes.length === 0 && (
        <EmptyState variant="inline" className="text-[11px]">
          {activeWindowIndex === null
            ? 'Select a window to inspect panes.'
            : `No panes found for window #${activeWindowIndex}.`}
        </EmptyState>
      )}
      {visiblePanes.map((paneInfo) => {
        const paneID = asText(paneInfo.paneId)
        const paneTitle = asText(paneInfo.title)
        const paneKey =
          paneID.trim() !== '' ? paneID : `${paneInfo.windowIndex}:${paneInfo.paneIndex}`
        const isActive = activePaneID === paneID
        const hasUnread = paneInfo.hasUnread ?? false
        const isPending = paneID.trim() !== '' && isPendingSplitPaneID(paneID)
        const canInteract = !isPending && paneID.trim() !== ''
        const canClose = canInteract && closeAllowed
        const paneLabel =
          paneTitle.trim() !== ''
            ? paneTitle
            : paneID.trim() !== ''
              ? paneID
              : `pane ${paneInfo.paneIndex}`
        return (
          <ContextMenu key={paneKey}>
            <ContextMenuTrigger asChild>
              <div
                data-active-tab={isActive}
                data-pane-id={isPending ? undefined : paneID}
                className={cn(
                  'inline-flex shrink-0 items-center overflow-hidden rounded border text-[11px] text-secondary-foreground',
                  isActive
                    ? 'border-primary/60'
                    : hasUnread
                      ? 'border-activity/55'
                      : isPending
                        ? 'border-border-subtle text-muted-foreground'
                        : 'border-border text-secondary-foreground',
                )}
              >
                <button
                  className={cn(
                    'inline-flex max-w-[16rem] items-center gap-1 px-1.5 py-0.5 whitespace-nowrap',
                    canInteract
                      ? 'cursor-pointer hover:text-foreground'
                      : 'cursor-default opacity-80',
                  )}
                  type="button"
                  disabled={!canInteract}
                  aria-current={isActive}
                  aria-busy={isPending}
                  aria-label={`Select pane #${paneInfo.paneIndex} ${paneLabel}`}
                  onClick={() => {
                    if (!canInteract) return
                    onSelectPane(paneID)
                  }}
                >
                  {isMobile ? paneInfo.paneIndex : <span className="truncate">{paneLabel}</span>}
                </button>
                {!isMobile && canClose && (
                  <button
                    className="grid h-5 w-5 cursor-pointer place-items-center border-l border-border-subtle text-secondary-foreground hover:bg-surface-close-hover hover:text-destructive-foreground"
                    type="button"
                    onKeyDown={(event) => {
                      if (event.repeat) event.preventDefault()
                    }}
                    disabled={targetPending}
                    onClick={() => onClosePane(paneID)}
                    aria-label={`Close pane ${paneID}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-44">
              <ContextMenuItem
                disabled={!canInteract || targetPending}
                onSelect={() => {
                  if (!canInteract) return
                  onRenamePane(paneInfo)
                }}
              >
                Rename pane
              </ContextMenuItem>
              <ContextMenuItem
                disabled={!canClose || targetPending}
                className="text-destructive-foreground focus:text-destructive-foreground"
                onSelect={() => {
                  if (!canClose) return
                  onClosePane(paneID)
                }}
              >
                Close pane
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        )
      })}
    </div>
  )
}
