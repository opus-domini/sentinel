import type { PaneInfo, Session, WindowInfo, WindowsResponse, PanesResponse } from '@/types'
import type { SessionActivityPatch } from '@/lib/tmuxSessionEvents'

export type RawWindowProjection = Partial<WindowInfo> & Record<string, unknown>
export type RawPaneProjection = Partial<PaneInfo> & Record<string, unknown>

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNonNegativeInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : fallback
}

export function hasRenderableInspectorState(
  session: string,
  windows: Array<WindowInfo>,
  panes: Array<PaneInfo>,
): boolean {
  const trimmedSession = session.trim()
  if (trimmedSession === '') {
    return false
  }
  return (
    windows.some((windowInfo) => windowInfo.session === trimmedSession) ||
    panes.some((paneInfo) => paneInfo.session === trimmedSession)
  )
}

export function isLikelyTransientInspectorError(message: string): boolean {
  const normalized = message.trim().toLowerCase()
  return (
    normalized === 'failed to fetch' ||
    normalized === 'network request failed' ||
    normalized.includes('networkerror') ||
    normalized.includes('fetch failed') ||
    normalized.includes('load failed') ||
    normalized.startsWith('http 502') ||
    normalized.startsWith('http 503') ||
    normalized.startsWith('http 504')
  )
}

export function formatInspectorErrorMessage(message: string): string {
  if (isLikelyTransientInspectorError(message)) {
    return 'Unable to refresh session details right now.'
  }
  return message
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : error instanceof Error && error.name === 'AbortError'
}

export function parseWindowProjection(
  rawWindow: RawWindowProjection,
  sessionFallback: string,
): WindowInfo | null {
  const sessionCandidate = asText(rawWindow.session)
  const session = sessionCandidate.trim() !== '' ? sessionCandidate : sessionFallback
  if (session !== sessionFallback) {
    return null
  }

  const index = rawWindow.index
  if (typeof index !== 'number' || !Number.isFinite(index) || index < 0) {
    return null
  }

  const name = asText(rawWindow.name)
  const displayName = asText(rawWindow.displayName)
  const unreadPanes = asNonNegativeInt(
    typeof rawWindow.unreadPanes === 'number' ? rawWindow.unreadPanes : undefined,
    0,
  )

  return {
    session,
    index: Math.trunc(index),
    name,
    displayName: displayName.trim() !== '' ? displayName : name,
    displayIcon: asText(rawWindow.displayIcon) || undefined,
    tmuxWindowId: asText(rawWindow.tmuxWindowId) || undefined,
    managed: rawWindow.managed === true,
    managedWindowId: asText(rawWindow.managedWindowId) || undefined,
    launcherId: asText(rawWindow.launcherId) || undefined,
    active: rawWindow.active === true,
    panes: asNonNegativeInt(typeof rawWindow.panes === 'number' ? rawWindow.panes : undefined, 0),
    unreadPanes,
    hasUnread: typeof rawWindow.hasUnread === 'boolean' ? rawWindow.hasUnread : unreadPanes > 0,
    rev: asNonNegativeInt(typeof rawWindow.rev === 'number' ? rawWindow.rev : undefined, 0),
    activityAt: asText(rawWindow.activityAt) || undefined,
  }
}

export function parsePaneProjection(
  rawPane: RawPaneProjection,
  sessionFallback: string,
): PaneInfo | null {
  const sessionCandidate = asText(rawPane.session)
  const session = sessionCandidate.trim() !== '' ? sessionCandidate : sessionFallback
  if (session !== sessionFallback) {
    return null
  }

  const windowIndex = rawPane.windowIndex
  const paneIndex = rawPane.paneIndex
  const paneId = asText(rawPane.paneId).trim()
  if (
    typeof windowIndex !== 'number' ||
    !Number.isFinite(windowIndex) ||
    windowIndex < 0 ||
    typeof paneIndex !== 'number' ||
    !Number.isFinite(paneIndex) ||
    paneIndex < 0 ||
    paneId === ''
  ) {
    return null
  }

  const revision = asNonNegativeInt(
    typeof rawPane.revision === 'number' ? rawPane.revision : undefined,
    0,
  )
  const seenRevision = asNonNegativeInt(
    typeof rawPane.seenRevision === 'number' ? rawPane.seenRevision : undefined,
    0,
  )

  return {
    session,
    windowIndex: Math.trunc(windowIndex),
    tmuxWindowId: asText(rawPane.tmuxWindowId) || undefined,
    windowActive: rawPane.windowActive,
    paneIndex: Math.trunc(paneIndex),
    paneId,
    title: asText(rawPane.title),
    active: rawPane.active === true,
    tty: asText(rawPane.tty),
    currentPath: asText(rawPane.currentPath) || undefined,
    startCommand: asText(rawPane.startCommand) || undefined,
    currentCommand: asText(rawPane.currentCommand) || undefined,
    tailPreview: asText(rawPane.tailPreview) || undefined,
    revision,
    seenRevision,
    hasUnread: typeof rawPane.hasUnread === 'boolean' ? rawPane.hasUnread : revision > seenRevision,
    changedAt: asText(rawPane.changedAt) || undefined,
  }
}

export function parseSortedWindowProjections(
  rawWindows: Array<unknown>,
  session: string,
): Array<WindowInfo> {
  const parsed: Array<WindowInfo> = []
  for (const rawWindow of rawWindows) {
    const windowInfo = parseWindowProjection(rawWindow as RawWindowProjection, session)
    if (windowInfo !== null) {
      parsed.push(windowInfo)
    }
  }
  parsed.sort((left, right) => left.index - right.index)
  return parsed
}

export function parseSortedPaneProjections(
  rawPanes: Array<unknown>,
  session: string,
): Array<PaneInfo> {
  const parsed: Array<PaneInfo> = []
  for (const rawPane of rawPanes) {
    const paneInfo = parsePaneProjection(rawPane as RawPaneProjection, session)
    if (paneInfo !== null) {
      parsed.push(paneInfo)
    }
  }
  parsed.sort((left, right) => {
    if (left.windowIndex !== right.windowIndex) {
      return left.windowIndex - right.windowIndex
    }
    return left.paneIndex - right.paneIndex
  })
  return parsed
}

export function stabilizeWindows(
  previousWindows: Array<WindowInfo>,
  nextWindows: Array<WindowInfo>,
): Array<WindowInfo> {
  if (previousWindows.length === 0 || nextWindows.length === 0) {
    return nextWindows
  }

  const previousByRuntime = new Map<string, WindowInfo>()
  const previousByManaged = new Map<string, WindowInfo>()
  const previousByIndex = new Map<string, WindowInfo>()

  for (const previous of previousWindows) {
    const runtimeID = (previous.tmuxWindowId ?? '').trim()
    if (runtimeID !== '') {
      previousByRuntime.set(runtimeID, previous)
    }

    const managedWindowID = (previous.managedWindowId ?? '').trim()
    if (managedWindowID !== '') {
      previousByManaged.set(managedWindowID, previous)
    }

    previousByIndex.set(`${previous.session}:${previous.index}`, previous)
  }

  return nextWindows.map((next) => {
    const runtimeID = (next.tmuxWindowId ?? '').trim()
    const managedWindowID = (next.managedWindowId ?? '').trim()
    let previous: WindowInfo | undefined
    if (runtimeID !== '') {
      previous = previousByRuntime.get(runtimeID)
    } else if (managedWindowID !== '') {
      previous = previousByManaged.get(managedWindowID)
    } else {
      previous = previousByIndex.get(`${next.session}:${next.index}`)
    }

    if (!previous || previous.sessionIdentity !== next.sessionIdentity) {
      return next
    }

    const merged = { ...next }
    if (merged.name.trim() === '' && previous.name.trim() !== '') {
      merged.name = previous.name
    }
    if (merged.displayName.trim() === '' && previous.displayName.trim() !== '') {
      merged.displayName = previous.displayName
    }
    if ((merged.tmuxWindowId ?? '').trim() === '') {
      merged.tmuxWindowId = previous.tmuxWindowId
    }

    const sameRuntimeIdentity =
      runtimeID !== '' && runtimeID === (previous.tmuxWindowId ?? '').trim()
    const sameManagedIdentity =
      managedWindowID !== '' && managedWindowID === (previous.managedWindowId ?? '').trim()

    if (!sameRuntimeIdentity && !sameManagedIdentity) {
      return merged
    }

    if (previous.managed) {
      merged.managed = true
      if ((merged.managedWindowId ?? '').trim() === '') {
        merged.managedWindowId = previous.managedWindowId
      }
      if ((merged.launcherId ?? '').trim() === '') {
        merged.launcherId = previous.launcherId
      }
      if ((merged.displayIcon ?? '').trim() === '') {
        merged.displayIcon = previous.displayIcon
      }
      const displayNameLooksDegraded =
        merged.displayName.trim() === '' || merged.displayName.trim() === merged.name.trim()
      if (displayNameLooksDegraded && previous.displayName.trim() !== '') {
        merged.displayName = previous.displayName
      }
    }

    return merged
  })
}

export function applySessionActivityPatchesToList(
  prev: Array<Session>,
  patchesByName: Map<string, SessionActivityPatch>,
): Array<Session> {
  return prev.map((item) => {
    const patch = patchesByName.get(item.name)
    if (!patch || (patch.user ?? '') !== (item.user ?? '') || (patch.rev ?? 0) < (item.rev ?? 0))
      return item

    const activityAt =
      typeof patch.activityAt === 'string' && patch.activityAt.trim() !== ''
        ? patch.activityAt
        : item.activityAt
    const lastContent = typeof patch.lastContent === 'string' ? patch.lastContent : item.lastContent
    const next = {
      ...item,
      activityAt,
      lastContent,
      unreadWindows: asNonNegativeInt(patch.unreadWindows, item.unreadWindows ?? 0),
      unreadPanes: asNonNegativeInt(patch.unreadPanes, item.unreadPanes ?? 0),
      rev: asNonNegativeInt(patch.rev, item.rev ?? 0),
    }
    if (
      next.activityAt === item.activityAt &&
      next.lastContent === item.lastContent &&
      next.unreadWindows === (item.unreadWindows ?? 0) &&
      next.unreadPanes === (item.unreadPanes ?? 0) &&
      next.rev === (item.rev ?? 0)
    ) {
      return item
    }
    return next
  })
}

// Activity projections can predate a successful command. They own only metadata.
export function mergeWindowActivity(current: Array<WindowInfo>, patch: Array<WindowInfo>) {
  const byId = new Map(patch.filter((w) => w.tmuxWindowId).map((w) => [w.tmuxWindowId, w]))
  return current.map((w) => {
    const p = byId.get(w.tmuxWindowId)
    if (!p || p.session !== w.session || (p.rev ?? 0) < (w.rev ?? 0)) return w
    return {
      ...w,
      rev: p.rev,
      unreadPanes: p.unreadPanes,
      hasUnread: p.hasUnread,
      activityAt: p.activityAt,
    }
  })
}

export function mergePaneActivity(current: Array<PaneInfo>, patch: Array<PaneInfo>) {
  const byId = new Map(patch.map((p) => [p.paneId, p]))
  return current.map((p) => {
    const next = byId.get(p.paneId)
    if (!next || p.session !== next.session || (next.revision ?? 0) < (p.revision ?? 0)) return p
    const seenRevision = Math.max(p.seenRevision ?? 0, next.seenRevision ?? 0)
    return {
      ...p,
      revision: next.revision,
      seenRevision,
      hasUnread: (next.revision ?? 0) > seenRevision,
      tailPreview: next.tailPreview ?? p.tailPreview,
      changedAt: next.changedAt ?? p.changedAt,
    }
  })
}

// The two list commands can straddle a reorder, split or server restart.
// A position and a count alone cannot establish parentage.
export function liveInspectorSnapshot(session: string, w: WindowsResponse, p: PanesResponse) {
  if (
    !w.sessionIdentity ||
    w.degraded ||
    p.degraded ||
    w.sessionIdentity !== p.sessionIdentity ||
    !Array.isArray(w.windows) ||
    !Array.isArray(p.panes) ||
    w.windows.length === 0
  )
    return null
  const windows = parseSortedWindowProjections(w.windows, session).map((item) => ({
    ...item,
    sessionIdentity: w.sessionIdentity,
  }))
  const panes = parseSortedPaneProjections(p.panes, session).map((item) => ({
    ...item,
    sessionIdentity: p.sessionIdentity,
  }))
  if (
    windows.length !== w.windows.length ||
    panes.length !== p.panes.length ||
    windows.filter((x) => x.active).length !== 1
  )
    return null
  const parents = new Map(windows.map((x) => [x.index, x]))
  if (
    parents.size !== windows.length ||
    new Set(windows.map((x) => x.tmuxWindowId)).size !== windows.length
  )
    return null
  const ids = new Set<string>()
  const positions = new Set<string>()
  const counts = new Map<number, number>()
  const active = new Set<number>()
  for (const pane of panes) {
    const parent = parents.get(pane.windowIndex)
    const position = `${pane.windowIndex}:${pane.paneIndex}`
    if (
      !parent?.tmuxWindowId ||
      pane.tmuxWindowId !== parent.tmuxWindowId ||
      pane.windowActive !== parent.active ||
      !/^%[0-9]+$/.test(pane.paneId) ||
      ids.has(pane.paneId) ||
      positions.has(position)
    )
      return null
    ids.add(pane.paneId)
    positions.add(position)
    counts.set(pane.windowIndex, (counts.get(pane.windowIndex) ?? 0) + 1)
    if (pane.active) {
      if (active.has(pane.windowIndex)) return null
      active.add(pane.windowIndex)
    }
  }
  if (!windows.every((x) => counts.get(x.index) === x.panes && active.has(x.index))) return null
  return { windows, panes, readStartedUs: Math.min(w.readStartedUs ?? 0, p.readStartedUs ?? 0) }
}
