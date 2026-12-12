import type { Session } from '@/types'
import { nextFrontSortOrder } from './sessionSidebarOrder'

export function buildOptimisticSession(
  name: string,
  at: string,
  icon = '',
  sortOrder = 1,
  user = '',
): Session {
  return {
    name,
    sortOrder,
    windows: 1,
    panes: 1,
    attached: 1,
    createdAt: at,
    activityAt: at,
    command: '',
    hash: '',
    lastContent: '',
    icon,
    user: user || undefined,
    unreadWindows: 0,
    unreadPanes: 0,
    rev: 0,
  }
}

export function upsertOptimisticAttachedSession(
  sessions: Array<Session>,
  sessionName: string,
  at: string,
  icon = '',
  user = '',
): Array<Session> {
  const index = sessions.findIndex((item) => item.name === sessionName)
  if (index === -1) {
    return [
      buildOptimisticSession(sessionName, at, icon, nextFrontSortOrder(sessions), user),
      ...sessions,
    ]
  }

  const existing = sessions[index]
  const attached = Math.max(1, existing.attached)
  const nextIcon = existing.icon || icon
  if (attached === existing.attached && existing.activityAt === at && existing.icon === nextIcon) {
    return sessions
  }

  const next = [...sessions]
  next[index] = {
    ...existing,
    attached,
    activityAt: at,
    icon: nextIcon,
  }
  return next
}

export function mergePendingCreateSessions(
  sessions: Array<Session>,
  pendingCreates: ReadonlyMap<string, string>,
): {
  sessions: Array<Session>
  sessionNamesForSync: Array<string>
  confirmedPendingNames: Array<string>
} {
  const backendNames = new Set(sessions.map((item) => item.name.trim()))
  const confirmedPendingNames: Array<string> = []
  let mergedSessions = sessions
  for (const [name, at] of pendingCreates) {
    if (backendNames.has(name)) {
      confirmedPendingNames.push(name)
      continue
    }
    mergedSessions = upsertOptimisticAttachedSession(mergedSessions, name, at)
  }

  const sessionNamesForSync = Array.from(new Set(mergedSessions.map((item) => item.name)))
  return {
    sessions: mergedSessions,
    sessionNamesForSync,
    confirmedPendingNames,
  }
}
