import { Info, Loader2, Menu, Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import AppSectionTitle from './layout/AppSectionTitle'
import ConnectionBadge from './ConnectionBadge'
import SessionTabs from './SessionTabs'
import { TooltipHelper } from './TooltipHelper'
import TerminalControls from './terminal/TerminalControls'
import PaneStrip from './tmux/PaneStrip'
import TerminalHost from './tmux/TerminalHost'
import WindowStrip from './tmux/WindowStrip'
import type { RefCallback } from 'react'
import type {
  ConnectionState,
  PaneInfo,
  SessionLauncher,
  SessionLifecycle,
  TmuxLauncher,
  WindowInfo,
} from '@/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { isEditableHotkeyTarget, useDocumentHotkeys } from '@/hooks/useHotkeys'
import { useViewport } from '@/contexts/ViewportContext'
import type { ModifierName, TerminalInput, TerminalModifiers } from '@/lib/terminalInput'

type TmuxTerminalPanelProps = {
  hostname?: string
  targetPending?: boolean
  connectionState: ConnectionState
  statusDetail: string
  sidebarCollapsed: boolean
  allSessions: Array<string>
  sessionLaunchers: Array<SessionLauncher>
  openTabs: Array<string>
  activeSession: string
  activitySessions?: ReadonlySet<string>
  sessionIcons?: ReadonlyMap<string, string>
  sessionLifecycles?: ReadonlyMap<string, SessionLifecycle>
  inspectorLoading: boolean
  inspectorError: string
  windows: Array<WindowInfo>
  panes: Array<PaneInfo>
  activeWindowIndex: number | null
  activePaneID: string | null
  termCols: number
  termRows: number
  getTerminalHostRef: (session: string) => RefCallback<HTMLDivElement>
  onToggleSidebarOpen: () => void
  onSelectWindow: (windowInfo: WindowInfo) => void
  onSelectPane: (paneID: string) => void
  onRenameWindow: (windowInfo: WindowInfo) => void
  onRenamePane: (paneInfo: PaneInfo) => void
  onCreateWindow: () => void
  launchers: Array<TmuxLauncher>
  recentLauncher: TmuxLauncher | null
  onLaunchLauncher: (launcherID: string) => void
  onOpenLaunchers?: () => void
  onReorderWindow?: (activeWindowID: string, overWindowID: string) => void
  onCloseWindow: (windowInfo: WindowInfo) => void
  onSplitPaneVertical: () => void
  onSplitPaneHorizontal: () => void
  onClosePane: (paneID: string) => void
  onRenameTab: (session: string) => void
  onKillTab: (session: string) => void
  onSelectTab: (session: string) => void
  onCloseTab: (session: string) => void
  onReorderTabs?: (from: number, to: number) => void
  onSendKey?: (input: TerminalInput) => boolean
  modifiers?: TerminalModifiers
  onToggleModifier?: (modifier: ModifierName) => void
  onLockModifier?: (modifier: ModifierName) => void
  selectionMode?: boolean
  hasSelection?: boolean
  onEnterSelectionMode?: () => void
  onCopySelection?: () => Promise<boolean>
  onCancelSelection?: () => void
  onFlushComposition?: () => void
  onFocusTerminal?: () => void
  onZoomIn?: () => void
  onZoomOut?: () => void
  onOpenCreateSession?: () => void
  onLaunchSessionLauncher?: (launcherID: string) => void
  onResync?: () => void
}

export default function TmuxTerminalPanel({
  hostname,
  targetPending = false,
  connectionState,
  statusDetail,
  sidebarCollapsed,
  allSessions,
  sessionLaunchers,
  openTabs,
  activeSession,
  activitySessions,
  sessionIcons,
  sessionLifecycles,
  inspectorLoading,
  inspectorError,
  windows,
  panes,
  activeWindowIndex,
  activePaneID,
  termCols,
  termRows,
  getTerminalHostRef,
  onToggleSidebarOpen,
  onSelectWindow,
  onSelectPane,
  onRenameWindow,
  onRenamePane,
  onCreateWindow,
  launchers,
  recentLauncher,
  onLaunchLauncher,
  onOpenLaunchers,
  onReorderWindow,
  onCloseWindow,
  onSplitPaneVertical,
  onSplitPaneHorizontal,
  onClosePane,
  onRenameTab,
  onKillTab,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  onSendKey,
  modifiers,
  onToggleModifier,
  onLockModifier,
  selectionMode = false,
  hasSelection = false,
  onEnterSelectionMode,
  onCopySelection,
  onCancelSelection,
  onFlushComposition,
  onFocusTerminal,
  onZoomIn,
  onZoomOut,
  onOpenCreateSession,
  onLaunchSessionLauncher,
  onResync,
}: TmuxTerminalPanelProps) {
  const { compactLayout, touchOptimized } = useViewport()
  const panelRef = useRef<HTMLElement | null>(null)
  const lockedTouchIDsRef = useRef<Set<number>>(new Set())
  const hasActiveSession = activeSession !== ''
  const showSessionTabs = compactLayout || sidebarCollapsed
  const showControls =
    touchOptimized &&
    hasActiveSession &&
    !!onSendKey &&
    !!onFocusTerminal &&
    !!modifiers &&
    !!onToggleModifier &&
    !!onLockModifier &&
    !!onEnterSelectionMode &&
    !!onCopySelection &&
    !!onCancelSelection
  const terminalLoadingMessage = (() => {
    if (!hasActiveSession || connectionState !== 'connecting') {
      return ''
    }
    const normalizedDetail = statusDetail.trim().toLowerCase()
    if (normalizedDetail.startsWith('reconnecting')) {
      return ''
    }
    if (normalizedDetail.startsWith('creating') || normalizedDetail.startsWith('opening')) {
      return 'Waiting for tmux server'
    }
    return 'Loading terminal'
  })()

  const isKeyboardVisible = useCallback(() => {
    if (document.documentElement.classList.contains('keyboard-visible')) return true
    const el = document.activeElement as HTMLElement | null
    if (!el) return false
    const tag = el.tagName.toLowerCase()
    return tag === 'textarea' || tag === 'input' || el.isContentEditable
  }, [])

  const [windowsLocked, setWindowsLocked] = useState(false)
  const [focusIntent, setFocusIntent] = useState<{
    session: string
    source: Element | null
  } | null>(null)
  const refocusTerminalAfterWindowAction = useCallback(() => {
    if (!touchOptimized && onFocusTerminal)
      setFocusIntent({ session: activeSession, source: document.activeElement })
  }, [activeSession, onFocusTerminal, touchOptimized])
  useEffect(() => {
    if (!focusIntent) return
    const cancel = () => setFocusIntent(null)
    if (
      focusIntent.session !== activeSession ||
      touchOptimized ||
      inspectorError ||
      selectionMode ||
      hasSelection
    ) {
      cancel()
      return
    }
    if (targetPending) {
      document.addEventListener('pointerdown', cancel, true)
      document.addEventListener('keydown', cancel, true)
      return () => {
        document.removeEventListener('pointerdown', cancel, true)
        document.removeEventListener('keydown', cancel, true)
      }
    }
    cancel()
    if (
      connectionState !== 'connected' ||
      document.querySelector('[role="dialog"]') ||
      window.getSelection()?.toString()
    )
      return
    const el = document.activeElement
    if (el !== document.body && (el !== focusIntent.source || isEditableHotkeyTarget(el))) return
    onFocusTerminal?.()
  }, [
    activeSession,
    connectionState,
    focusIntent,
    hasSelection,
    inspectorError,
    onFocusTerminal,
    selectionMode,
    targetPending,
    touchOptimized,
  ])

  const handleCreateWindow = useCallback(() => {
    if (windowsLocked || targetPending) return
    onCreateWindow()
    refocusTerminalAfterWindowAction()
  }, [windowsLocked, targetPending, onCreateWindow, refocusTerminalAfterWindowAction])

  const handleLaunchLauncher = useCallback(
    (launcherID: string) => {
      if (windowsLocked || targetPending) return
      onLaunchLauncher(launcherID)
      refocusTerminalAfterWindowAction()
    },
    [windowsLocked, targetPending, onLaunchLauncher, refocusTerminalAfterWindowAction],
  )

  const handleCloseActiveWindow = useCallback(() => {
    if (activeWindowIndex === null) {
      return
    }
    const target = windows.find((w) => w.index === activeWindowIndex)
    if (!target?.tmuxWindowId) return
    onCloseWindow(target)
    refocusTerminalAfterWindowAction()
  }, [windows, activeWindowIndex, onCloseWindow, refocusTerminalAfterWindowAction])

  const handleSelectAdjacentWindow = useCallback(
    (direction: 'left' | 'right') => {
      if (activeWindowIndex === null || windows.length < 2) {
        return
      }

      const sortedWindowIndexes = [...windows]
        .map((windowInfo) => windowInfo.index)
        .sort((left, right) => left - right)
      const activePosition = sortedWindowIndexes.indexOf(activeWindowIndex)
      if (activePosition === -1) {
        return
      }

      const nextPosition = direction === 'left' ? activePosition - 1 : activePosition + 1
      const nextWindowIndex = sortedWindowIndexes[nextPosition]
      if (nextWindowIndex === undefined) {
        return
      }

      const target = windows.find((w) => w.index === nextWindowIndex)
      if (!target?.tmuxWindowId) return
      onSelectWindow(target)
      refocusTerminalAfterWindowAction()
    },
    [activeWindowIndex, onSelectWindow, refocusTerminalAfterWindowAction, windows],
  )

  const handleMoveActiveWindow = useCallback(
    (direction: 'left' | 'right') => {
      if (!onReorderWindow || activeWindowIndex === null || windows.length < 2) {
        return
      }

      const sortedWindows = [...windows].sort((left, right) => left.index - right.index)
      const activePosition = sortedWindows.findIndex(
        (windowInfo) => windowInfo.index === activeWindowIndex,
      )
      if (activePosition === -1) {
        return
      }

      const targetPosition = direction === 'left' ? activePosition - 1 : activePosition + 1
      const targetWindow = sortedWindows[targetPosition]
      if (!targetWindow) {
        return
      }

      const activeWindowID = sortedWindows[activePosition]?.tmuxWindowId?.trim() ?? ''
      const targetWindowID = targetWindow.tmuxWindowId?.trim() ?? ''
      if (!activeWindowID || !targetWindowID) {
        return
      }

      onReorderWindow(activeWindowID, targetWindowID)
      refocusTerminalAfterWindowAction()
    },
    [activeWindowIndex, onReorderWindow, refocusTerminalAfterWindowAction, windows],
  )

  const isPanelHotkey = useCallback((event: KeyboardEvent) => {
    const panel = panelRef.current
    const target = event.target
    if (panel && target instanceof Element && !panel.contains(target) && target !== document.body) {
      return false
    }
    return !isEditableHotkeyTarget(target, { allowTerminalTarget: true })
  }, [])

  useDocumentHotkeys(
    [
      {
        key: 't',
        ctrl: true,
        meta: false,
        alt: false,
        shift: false,
        allowTerminalTarget: true,
        when: isPanelHotkey,
        handler: (event) => {
          if (!windowsLocked && !targetPending && !event.repeat) handleCreateWindow()
        },
      },
      {
        key: 'w',
        ctrl: true,
        meta: false,
        alt: false,
        shift: false,
        allowTerminalTarget: true,
        when: isPanelHotkey,
        handler: (event) => {
          if (!windowsLocked && !targetPending && !event.repeat) handleCloseActiveWindow()
        },
      },
      {
        key: 'PageUp',
        ctrl: true,
        meta: false,
        alt: false,
        shift: false,
        allowTerminalTarget: true,
        when: isPanelHotkey,
        handler: () => handleSelectAdjacentWindow('left'),
      },
      {
        key: 'PageUp',
        ctrl: true,
        meta: false,
        alt: false,
        shift: true,
        allowTerminalTarget: true,
        when: isPanelHotkey,
        handler: (event) => {
          if (!windowsLocked && !targetPending && !event.repeat) handleMoveActiveWindow('left')
        },
      },
      {
        key: 'PageDown',
        ctrl: true,
        meta: false,
        alt: false,
        shift: false,
        allowTerminalTarget: true,
        when: isPanelHotkey,
        handler: () => handleSelectAdjacentWindow('right'),
      },
      {
        key: 'PageDown',
        ctrl: true,
        meta: false,
        alt: false,
        shift: true,
        allowTerminalTarget: true,
        when: isPanelHotkey,
        handler: (event) => {
          if (!windowsLocked && !targetPending && !event.repeat) handleMoveActiveWindow('right')
        },
      },
    ],
    { enabled: hasActiveSession },
  )

  useEffect(() => {
    if (!touchOptimized) {
      return
    }

    const lockedTouchIDs = lockedTouchIDsRef.current
    const isLockedTarget = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest('[data-sentinel-touch-lock]') !== null

    const onTouchStart = (event: TouchEvent) => {
      const lockGesture = isLockedTarget(event.target)
      for (const touch of Array.from(event.changedTouches)) {
        if (lockGesture) {
          lockedTouchIDs.add(touch.identifier)
          continue
        }
        lockedTouchIDs.delete(touch.identifier)
      }
    }

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches?.length > 1) return
      for (const touch of Array.from(event.changedTouches)) {
        if (!lockedTouchIDs.has(touch.identifier)) {
          continue
        }
        event.preventDefault()
        return
      }
    }

    const clearTouches = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        lockedTouchIDs.delete(touch.identifier)
      }
    }

    document.addEventListener('touchstart', onTouchStart, {
      passive: true,
      capture: true,
    })
    document.addEventListener('touchmove', onTouchMove, {
      passive: false,
      capture: true,
    })
    document.addEventListener('touchend', clearTouches, {
      passive: true,
      capture: true,
    })
    document.addEventListener('touchcancel', clearTouches, {
      passive: true,
      capture: true,
    })

    return () => {
      lockedTouchIDs.clear()
      document.removeEventListener('touchstart', onTouchStart, true)
      document.removeEventListener('touchmove', onTouchMove, true)
      document.removeEventListener('touchend', clearTouches, true)
      document.removeEventListener('touchcancel', clearTouches, true)
    }
  }, [touchOptimized])

  return (
    <main
      ref={panelRef}
      data-tmux-session={activeSession}
      data-target-ready={hasActiveSession && !targetPending && connectionState === 'connected'}
      className={cn(
        'grid min-h-0 min-w-0 grid-cols-1 overflow-hidden bg-background',
        showSessionTabs
          ? showControls
            ? 'grid-rows-[44px_30px_1fr_auto_28px]'
            : 'grid-rows-[44px_30px_1fr_28px]'
          : showControls
            ? 'grid-rows-[44px_1fr_auto_28px]'
            : 'grid-rows-[44px_1fr_28px]',
      )}
    >
      <header className="flex min-w-0 items-center justify-between gap-2 border-b border-border bg-card px-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className={compactLayout ? undefined : 'hidden'}
            onClick={onToggleSidebarOpen}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <AppSectionTitle hostname={hostname} section="tmux" />
        </div>
        {targetPending && hasActiveSession && connectionState === 'connected' && (
          <span role="status" className="text-xs text-muted-foreground">
            {inspectorError || 'Switching · input paused'}
          </span>
        )}
        <ConnectionBadge state={connectionState} detail={statusDetail} onClick={onResync} />
      </header>

      {showSessionTabs && (
        <SessionTabs
          allSessions={allSessions}
          sessionLaunchers={sessionLaunchers}
          openTabs={openTabs}
          activeSession={activeSession}
          activitySessions={activitySessions}
          sessionIcons={sessionIcons}
          sessionLifecycles={sessionLifecycles}
          onSelect={onSelectTab}
          onClose={onCloseTab}
          onRename={onRenameTab}
          onKill={onKillTab}
          onReorder={onReorderTabs}
          onCreateSession={onOpenCreateSession}
          onLaunchSessionLauncher={onLaunchSessionLauncher}
        />
      )}

      <section
        className={cn(
          'min-h-0 min-w-0 border-x border-border-subtle',
          hasActiveSession
            ? 'grid grid-cols-1 grid-rows-[36px_1fr]'
            : 'flex items-center justify-center',
        )}
      >
        {hasActiveSession ? (
          <>
            <div className="flex min-w-0 items-center overflow-hidden border-b border-border-subtle bg-surface-overlay px-2.5">
              <WindowStrip
                targetPending={targetPending}
                windowsLocked={windowsLocked}
                onToggleLock={() => setWindowsLocked((prev) => !prev)}
                hasActiveSession={hasActiveSession}
                inspectorLoading={inspectorLoading}
                inspectorError={inspectorError}
                windows={windows}
                activeWindowIndex={activeWindowIndex}
                launchers={launchers}
                recentLauncher={recentLauncher}
                onSelectWindow={(idx) => {
                  onSelectWindow(idx)
                  refocusTerminalAfterWindowAction()
                }}
                onCloseWindow={(target) => {
                  if (windowsLocked || targetPending) return
                  onCloseWindow(target)
                  refocusTerminalAfterWindowAction()
                }}
                onRenameWindow={onRenameWindow}
                onCreateWindow={handleCreateWindow}
                onLaunchLauncher={handleLaunchLauncher}
                onOpenLaunchers={() => onOpenLaunchers?.()}
                onReorderWindow={
                  onReorderWindow &&
                  ((a, b) => {
                    if (windowsLocked || targetPending) return
                    onReorderWindow(a, b)
                    refocusTerminalAfterWindowAction()
                  })
                }
              />
            </div>

            <div className="relative min-h-0 overflow-hidden">
              <TerminalHost
                openTabs={openTabs}
                activeSession={activeSession}
                getTerminalHostRef={getTerminalHostRef}
              />
              {terminalLoadingMessage !== '' && (
                <div className="absolute inset-0 z-10 grid place-items-center bg-surface-inset">
                  <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.02em] text-secondary-foreground/70">
                    <Loader2 className="size-3.5 animate-spin" />
                    {terminalLoadingMessage}
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="text-center">
            <p className="text-[13px] text-muted-foreground">
              {compactLayout
                ? 'Open the menu to attach a session'
                : 'Attach to a session from the sidebar'}
            </p>
            <div className="mt-3 flex items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className={cn('h-7 cursor-pointer text-[11px]', !compactLayout && 'hidden')}
                onClick={onToggleSidebarOpen}
              >
                Open menu
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 cursor-pointer text-[11px]"
                onClick={onOpenCreateSession}
              >
                Create new session
              </Button>
            </div>
          </div>
        )}
      </section>

      {showControls && (
        <TerminalControls
          onSendKey={onSendKey}
          onFlushComposition={onFlushComposition}
          onRefocus={onFocusTerminal}
          inputEnabled={connectionState === 'connected' && !targetPending}
          modifiers={modifiers}
          onToggleModifier={onToggleModifier}
          onLockModifier={onLockModifier}
          selectionMode={selectionMode}
          hasSelection={hasSelection}
          onEnterSelectionMode={onEnterSelectionMode}
          onCopySelection={onCopySelection}
          onCancelSelection={onCancelSelection}
          isKeyboardVisible={isKeyboardVisible}
        />
      )}

      <footer
        className="relative z-20 flex items-center justify-between gap-2 overflow-hidden border-t border-border bg-card px-2.5 text-[12px] text-secondary-foreground"
        data-sentinel-touch-lock
        style={{ touchAction: 'pinch-zoom', overscrollBehaviorY: 'none' }}
      >
        <div className="min-w-0 flex-1 overflow-hidden text-[11px] text-secondary-foreground">
          <PaneStrip
            targetPending={targetPending}
            windowsLocked={windowsLocked}
            hasActiveSession={hasActiveSession}
            inspectorLoading={inspectorLoading}
            inspectorError={inspectorError}
            panes={panes}
            activeWindowIndex={activeWindowIndex}
            activePaneID={activePaneID}
            onSelectPane={(paneID) => {
              onSelectPane(paneID)
              refocusTerminalAfterWindowAction()
            }}
            onClosePane={(target) => {
              onClosePane(target)
              refocusTerminalAfterWindowAction()
            }}
            onRenamePane={onRenamePane}
            onSplitPaneVertical={() => {
              onSplitPaneVertical()
              refocusTerminalAfterWindowAction()
            }}
            onSplitPaneHorizontal={() => {
              onSplitPaneHorizontal()
              refocusTerminalAfterWindowAction()
            }}
          />
        </div>
        {hasActiveSession && (
          <div className="terminal-footer-meta flex shrink-0 items-center gap-1 whitespace-nowrap">
            <TooltipHelper content="Zoom out">
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-secondary-foreground hover:bg-surface-active"
                onClick={onZoomOut}
                aria-label="Decrease font size"
              >
                <Minus className="h-3 w-3" />
              </button>
            </TooltipHelper>
            <TooltipHelper content="Zoom in">
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-secondary-foreground hover:bg-surface-active"
                onClick={onZoomIn}
                aria-label="Increase font size"
              >
                <Plus className="h-3 w-3" />
              </button>
            </TooltipHelper>
            {compactLayout ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-secondary-foreground hover:bg-surface-active"
                    aria-label={`Terminal dimensions: ${termCols} columns by ${termRows} rows`}
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36">
                  <DropdownMenuLabel className="px-2 py-1.5">
                    <span className="text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                      Terminal size
                    </span>
                    <dl className="mt-1 grid gap-1 text-xs text-secondary-foreground">
                      <div className="flex items-center justify-between gap-4">
                        <dt>Columns</dt>
                        <dd className="font-semibold text-foreground">{termCols}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <dt>Rows</dt>
                        <dd className="font-semibold text-foreground">{termRows}</dd>
                      </div>
                    </dl>
                  </DropdownMenuLabel>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="ml-0.5">
                cols {termCols} rows {termRows}
              </span>
            )}
          </div>
        )}
      </footer>
    </main>
  )
}
