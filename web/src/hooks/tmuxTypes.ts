import type { MutableRefObject } from 'react'
import type { ApiRequestFn } from '@/api/client'
import type { PaneInfo, WindowInfo } from '@/types'
import type { SessionActivityPatch } from '@/lib/tmuxSessionEvents'
import type { TabsAction, TabsState } from '@/tabsReducer'

// ---------------------------------------------------------------------------
// Shared ref types created in TmuxPage and passed to hooks
// ---------------------------------------------------------------------------

export type TabsStateRef = MutableRefObject<TabsState>

// ---------------------------------------------------------------------------
// Patch / delta types (previously inline in tmux.tsx)
// ---------------------------------------------------------------------------

export type SeenAckMessage = {
  eventId?: number
  type?: string
  requestId?: string
  globalRev?: number
  sessionPatches?: Array<SessionActivityPatch>
  inspectorPatches?: Array<InspectorSessionPatch>
}

export type TmuxSessionsUpdatedPayload = {
  session?: string
  action?: string
  globalRev?: number
  sessionPatches?: Array<SessionActivityPatch>
  inspectorPatches?: Array<InspectorSessionPatch>
  sessions?: Array<string>
  operationId?: string
}

export type TmuxInspectorUpdatedPayload = {
  session?: string
  action?: string
  index?: number
  paneId?: string
  createdId?: string
  direction?: string
  operationId?: string
}

export type SeenCommandPayload = {
  session: string
  scope: 'pane' | 'window' | 'session'
  paneId?: string
  windowIndex?: number
}

export type InspectorWindowPatch = {
  session?: string
  index?: number
  name?: string
  displayName?: string
  displayIcon?: string
  tmuxWindowId?: string
  managed?: boolean
  managedWindowId?: string
  launcherId?: string
  active?: boolean
  panes?: number
  unreadPanes?: number
  hasUnread?: boolean
  rev?: number
  activityAt?: string
}

export type InspectorPanePatch = {
  tmuxWindowId?: string
  session?: string
  windowIndex?: number
  paneIndex?: number
  paneId?: string
  title?: string
  active?: boolean
  tty?: string
  currentPath?: string
  startCommand?: string
  currentCommand?: string
  tailPreview?: string
  revision?: number
  seenRevision?: number
  hasUnread?: boolean
  changedAt?: string
}

export type InspectorSessionPatch = {
  capturedUs?: number
  user?: string
  session?: string
  windows?: Array<InspectorWindowPatch>
  panes?: Array<InspectorPanePatch>
}

export type ActivityDeltaChange = {
  id?: number
  globalRev?: number
  entityType?: string
  session?: string
  windowIndex?: number
  paneId?: string
  changeKind?: string
  changedAt?: string
}

export type ActivityDeltaResponse = {
  since?: number
  limit?: number
  globalRev?: number
  overflow?: boolean
  changes?: Array<ActivityDeltaChange>
  sessionPatches?: Array<SessionActivityPatch>
  inspectorPatches?: Array<InspectorSessionPatch>
}

// ---------------------------------------------------------------------------
// Runtime metrics
// ---------------------------------------------------------------------------

export type RuntimeMetrics = {
  wsMessages: number
  wsReconnects: number
  wsOpenCount: number
  wsCloseCount: number
  sessionsRefreshCount: number
  inspectorRefreshCount: number
  fallbackRefreshCount: number
  deltaSyncCount: number
  deltaSyncErrors: number
  deltaOverflowCount: number
}

// ---------------------------------------------------------------------------
// Common callback types used across hooks
// ---------------------------------------------------------------------------

export type DispatchTabs = (action: TabsAction) => void

export type ApiFunction = ApiRequestFn

// ---------------------------------------------------------------------------
// Helpers hoisted to module level
// ---------------------------------------------------------------------------

export function asNonNegativeInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : fallback
}

export function isTmuxBinaryMissingMessage(message: string): boolean {
  const normalized = message.trim().toLowerCase()
  return normalized.includes('tmux binary not found')
}

export function sameWindowProjection(left: Array<WindowInfo>, right: Array<WindowInfo>): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]
    const b = right[i]
    if (
      a.session !== b.session ||
      a.index !== b.index ||
      a.sessionIdentity !== b.sessionIdentity ||
      a.name !== b.name ||
      a.displayName !== b.displayName ||
      (a.displayIcon ?? '') !== (b.displayIcon ?? '') ||
      (a.tmuxWindowId ?? '') !== (b.tmuxWindowId ?? '') ||
      (a.managed ?? false) !== (b.managed ?? false) ||
      (a.managedWindowId ?? '') !== (b.managedWindowId ?? '') ||
      (a.launcherId ?? '') !== (b.launcherId ?? '') ||
      a.active !== b.active ||
      a.panes !== b.panes ||
      (a.unreadPanes ?? 0) !== (b.unreadPanes ?? 0) ||
      (a.hasUnread ?? false) !== (b.hasUnread ?? false) ||
      (a.rev ?? 0) !== (b.rev ?? 0) ||
      (a.activityAt ?? '') !== (b.activityAt ?? '')
    ) {
      return false
    }
  }
  return true
}

export function samePaneProjection(left: Array<PaneInfo>, right: Array<PaneInfo>): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]
    const b = right[i]
    if (
      a.session !== b.session ||
      a.windowIndex !== b.windowIndex ||
      a.windowActive !== b.windowActive ||
      a.sessionIdentity !== b.sessionIdentity ||
      a.tmuxWindowId !== b.tmuxWindowId ||
      a.paneIndex !== b.paneIndex ||
      a.paneId !== b.paneId ||
      a.title !== b.title ||
      a.active !== b.active ||
      a.tty !== b.tty ||
      (a.tailPreview ?? '') !== (b.tailPreview ?? '') ||
      (a.revision ?? 0) !== (b.revision ?? 0) ||
      (a.seenRevision ?? 0) !== (b.seenRevision ?? 0) ||
      (a.hasUnread ?? false) !== (b.hasUnread ?? false) ||
      (a.changedAt ?? '') !== (b.changedAt ?? '')
    ) {
      return false
    }
  }
  return true
}

export function resolvePresenceTerminalID(generateId: () => string): string {
  const key = 'sentinel.tmux.presence.terminalId'
  const fromStorage = window.sessionStorage.getItem(key)
  if (fromStorage && fromStorage.trim() !== '') {
    return fromStorage
  }

  const generated = generateId()
  window.sessionStorage.setItem(key, generated)
  return generated
}
