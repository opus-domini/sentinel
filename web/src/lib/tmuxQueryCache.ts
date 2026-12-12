import type { PaneInfo, WindowInfo } from '@/types'

export const TMUX_SESSIONS_QUERY_KEY = ['tmux', 'sessions'] as const

export type TmuxInspectorSnapshot = {
  readStartedUs?: number
  windows: Array<WindowInfo>
  panes: Array<PaneInfo>
}

export function tmuxInspectorQueryKey(session: string): readonly ['tmux', 'inspector', string] {
  return ['tmux', 'inspector', session.trim()] as const
}

export function shouldCacheActiveInspectorSnapshot(
  activeSession: string,
  windows: Array<WindowInfo>,
  panes: Array<PaneInfo>,
): boolean {
  const active = activeSession.trim()
  if (active === '') return false

  return (
    windows.length + panes.length > 0 &&
    windows.every((w) => w.session === active && w.tmuxWindowId !== '') &&
    panes.every((p) => p.session === active && p.paneId.startsWith('%'))
  )
}
