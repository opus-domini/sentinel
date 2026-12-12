import type { PaneInfo, WindowInfo } from '@/types'

export type TmuxCloseTarget =
  | { type: 'window'; windowIndex: number }
  | { type: 'pane'; paneID: string }

export type TmuxCloseTransition = {
  windows: Array<WindowInfo>
  panes: Array<PaneInfo>
  activeWindowIndex: number | null
  activePaneID: string | null
  removed: boolean
  sessionEnded: boolean
}

function projectSelection(
  windows: Array<WindowInfo>,
  panes: Array<PaneInfo>,
  activeWindowIndex: number | null,
  activePaneID: string | null,
): Pick<TmuxCloseTransition, 'windows' | 'panes'> {
  return {
    windows: windows.map((windowInfo) => ({
      ...windowInfo,
      active: windowInfo.index === activeWindowIndex,
      panes: panes.filter((paneInfo) => paneInfo.windowIndex === windowInfo.index).length,
    })),
    panes: panes.map((paneInfo) => ({
      ...paneInfo,
      active:
        paneInfo.windowIndex === activeWindowIndex
          ? paneInfo.paneId === activePaneID
          : paneInfo.active,
    })),
  }
}

export function deriveTmuxCloseTransition(
  windows: Array<WindowInfo>,
  panes: Array<PaneInfo>,
  activeWindowIndex: number | null,
  activePaneID: string | null,
  target: TmuxCloseTarget,
): TmuxCloseTransition {
  const resolvedActiveWindowIndex =
    activeWindowIndex ?? windows.find((windowInfo) => windowInfo.active)?.index ?? null
  const resolvedActivePaneID =
    activePaneID ??
    panes.find((paneInfo) => paneInfo.windowIndex === resolvedActiveWindowIndex && paneInfo.active)
      ?.paneId ??
    null

  let remainingWindows = windows
  let remainingPanes = panes
  let removedPane: PaneInfo | null = null

  if (target.type === 'window') {
    const removedWindow = windows.find((windowInfo) => windowInfo.index === target.windowIndex)
    if (!removedWindow) {
      return {
        windows,
        panes,
        activeWindowIndex: resolvedActiveWindowIndex,
        activePaneID: resolvedActivePaneID,
        removed: false,
        sessionEnded: false,
      }
    }
    remainingWindows = windows.filter((windowInfo) => windowInfo.index !== removedWindow.index)
    remainingPanes = panes.filter((paneInfo) => paneInfo.windowIndex !== removedWindow.index)
  } else {
    removedPane = panes.find((paneInfo) => paneInfo.paneId === target.paneID) ?? null
    if (!removedPane) {
      return {
        windows,
        panes,
        activeWindowIndex: resolvedActiveWindowIndex,
        activePaneID: resolvedActivePaneID,
        removed: false,
        sessionEnded: false,
      }
    }
    remainingPanes = panes.filter((paneInfo) => paneInfo.paneId !== removedPane?.paneId)
    const windowStillExists = remainingPanes.some(
      (paneInfo) => paneInfo.windowIndex === removedPane?.windowIndex,
    )
    if (!windowStillExists) {
      remainingWindows = windows.filter(
        (windowInfo) => windowInfo.index !== removedPane?.windowIndex,
      )
    }
  }

  if (remainingWindows.length === 0) {
    return {
      windows: [],
      panes: [],
      activeWindowIndex: null,
      activePaneID: null,
      removed: true,
      sessionEnded: true,
    }
  }

  // tmux may choose the last visited window. Do not predict its successor.
  const nextActiveWindowIndex = remainingWindows.some((w) => w.index === resolvedActiveWindowIndex)
    ? resolvedActiveWindowIndex
    : null
  const nextActivePaneID = remainingPanes.some(
    (p) => p.windowIndex === nextActiveWindowIndex && p.paneId === resolvedActivePaneID,
  )
    ? resolvedActivePaneID
    : null

  const projected = projectSelection(
    remainingWindows,
    remainingPanes,
    nextActiveWindowIndex,
    nextActivePaneID,
  )
  return {
    ...projected,
    activeWindowIndex: nextActiveWindowIndex,
    activePaneID: nextActivePaneID,
    removed: true,
    sessionEnded: false,
  }
}
