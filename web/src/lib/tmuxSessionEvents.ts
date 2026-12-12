export type SessionActivityPatch = {
  capturedUs?: number
  user?: string
  name?: string
  attached?: number
  windows?: number
  panes?: number
  activityAt?: string
  lastContent?: string
  unreadWindows?: number
  unreadPanes?: number
  rev?: number
}

export type SessionPatchApplyResult = {
  structureChanged?: boolean
  hasInputPatches: boolean
  applied: boolean
  hasUnknownSession: boolean
}

export type ClassifyPatchesResult = {
  hasInputPatches: boolean
  hasUnknownSession: boolean
  applicableNames: Array<string>
}

export function classifySessionPatches(
  rawPatches: Array<SessionActivityPatch> | undefined,
  knownSessionNames: ReadonlySet<string>,
  trackedSessionNames: ReadonlySet<string>,
): ClassifyPatchesResult {
  if (!Array.isArray(rawPatches) || rawPatches.length === 0) {
    return {
      hasInputPatches: false,
      hasUnknownSession: false,
      applicableNames: [],
    }
  }

  let hasInputPatches = false
  let hasUnknownSession = false
  const applicableNames: Array<string> = []
  for (const patch of rawPatches) {
    const name = patch.name?.trim() ?? ''
    if (name === '') continue
    hasInputPatches = true
    if (!knownSessionNames.has(name)) {
      hasUnknownSession = true
      continue
    }
    if (!trackedSessionNames.has(name)) {
      continue
    }
    applicableNames.push(name)
  }
  return { hasInputPatches, hasUnknownSession, applicableNames }
}

export function shouldRefreshSessionsFromEvent(
  actionRaw: string | undefined,
  patchResult: SessionPatchApplyResult,
): { refresh: boolean; minGapMs?: number } {
  const action = (actionRaw ?? '').trim().toLowerCase()
  const { hasInputPatches, applied, hasUnknownSession } = patchResult

  if (
    action === 'removed' ||
    (action === 'activity' && (hasUnknownSession || patchResult.structureChanged))
  )
    return { refresh: true }
  if (action === 'activity' || action === 'seen') {
    if (applied && !hasUnknownSession) {
      return { refresh: false }
    }
    if (hasInputPatches && !hasUnknownSession) {
      // Server already sent patch data; local policy may intentionally
      // skip applying patches for untracked idle sessions.
      return { refresh: false }
    }
    return { refresh: true, minGapMs: 20_000 }
  }

  if (applied && !hasUnknownSession) {
    return { refresh: false }
  }
  return { refresh: true }
}
