import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { isTmuxBinaryMissingMessage, samePaneProjection, sameWindowProjection } from './tmuxTypes'
import { useInspectorMutations } from './useInspectorMutations'
import type {
  InspectorOperationDescriptor,
  PendingInspectorOperation,
} from './useInspectorMutations'
import { useInspectorRename } from './useInspectorRename'
import type {
  ConnectionState,
  PaneInfo,
  PanesResponse,
  SessionsResponse,
  Session,
  WindowInfo,
  WindowsResponse,
} from '@/types'
import type { TmuxInspectorSnapshot } from '@/lib/tmuxQueryCache'
import type { SessionActivityPatch, SessionPatchApplyResult } from '@/lib/tmuxSessionEvents'
import { classifySessionPatches } from '@/lib/tmuxSessionEvents'
import type {
  ApiFunction,
  DispatchTabs,
  InspectorSessionPatch,
  RuntimeMetrics,
  TabsStateRef,
} from './tmuxTypes'
import { shouldCacheActiveInspectorSnapshot, tmuxInspectorQueryKey } from '@/lib/tmuxQueryCache'
import { shouldSkipInspectorRefresh } from '@/lib/tmuxInspectorRefresh'
import {
  applySessionActivityPatchesToList,
  formatInspectorErrorMessage,
  hasRenderableInspectorState,
  isAbortError,
  isLikelyTransientInspectorError,
  parseSortedPaneProjections,
  parseSortedWindowProjections,
  stabilizeWindows,
  liveInspectorSnapshot,
  mergePaneActivity,
  mergeWindowActivity,
} from '@/lib/tmuxInspectorProjection'
import {
  clearPendingWindowCreatesForSession,
  clearPendingWindowPaneFloor,
  clearPendingWindowPaneFloorsForSession,
  mergePendingInspectorSnapshot,
  isPendingSplitPaneID,
  removePendingWindowCreate,
} from '@/lib/tmuxInspectorOptimistic'

type UseInspectorOptions = {
  inputSessionRef: React.MutableRefObject<string> & { generation?: number }
  api: ApiFunction
  tabsStateRef: TabsStateRef
  sessionsRef: React.MutableRefObject<Array<Session>>
  runtimeMetricsRef: React.MutableRefObject<RuntimeMetrics>
  activeSession: string
  setTmuxUnavailable: (unavailable: boolean) => void
  setSessions: React.Dispatch<React.SetStateAction<Array<Session>>>
  refreshSessions: (onLive?: (data: SessionsResponse) => void) => Promise<void>
  pushErrorToast: (title: string, message: string) => void
  pushSuccessToast: (title: string, message: string) => void
  setConnection: (state: ConnectionState, detail: string, session?: string) => void
  dispatchTabs: DispatchTabs
  closeCurrentSocket: (reason: string, session?: string) => void
  resetTerminal: (session?: string) => void
}

const inspectorCreateConvergenceTimeoutMs = 4_000

export function useInspector(options: UseInspectorOptions) {
  const {
    inputSessionRef,
    api,
    tabsStateRef,
    sessionsRef,
    runtimeMetricsRef,
    activeSession,
    setTmuxUnavailable,
    setSessions,
    refreshSessions,
    pushErrorToast,
    pushSuccessToast,
    setConnection,
    dispatchTabs,
    closeCurrentSocket,
    resetTerminal,
  } = options

  const queryClient = useQueryClient()
  // Keep the active confirmed snapshot alive even through a long idle period.
  useQuery({
    queryKey: tmuxInspectorQueryKey(activeSession),
    queryFn: skipToken,
    notifyOnChangeProps: [],
  })
  const owner = useMemo(() => ({ session: activeSession.trim() }), [activeSession])
  const currentOwner = useRef<typeof owner | null>(null)
  const isCurrent = useCallback(
    (target: string) => currentOwner.current === owner && target === owner.session,
    [owner],
  )
  const inspectorGenerationRef = useRef(0)
  const pendingCreateSessionsRef = useRef(new Map<string, string>())
  const pendingCreateWindowsRef = useRef(new Map<string, Set<number>>())
  const pendingWindowPaneFloorsRef = useRef(new Map<string, Map<number, number>>())
  const pendingWindowCreateOpsRef = useRef(new Map<string, PendingInspectorOperation>())
  const pendingPaneSplitOpsRef = useRef(new Map<string, PendingInspectorOperation>())
  const commandSessions = useRef(new Map<string, string>())
  useEffect(() => {
    const metrics = runtimeMetricsRef.current
    const pending = [
      commandSessions,
      pendingCreateSessionsRef,
      pendingCreateWindowsRef,
      pendingWindowPaneFloorsRef,
      pendingWindowCreateOpsRef,
      pendingPaneSplitOpsRef,
    ].map((ref) => ref.current)
    Object.defineProperty(metrics, 'pendingOperations', {
      configurable: true,
      enumerable: true,
      get: () => pending.reduce((sum, items) => sum + items.size, 0),
    })
    return () => {
      Reflect.deleteProperty(metrics, 'pendingOperations')
    }
  }, [runtimeMetricsRef])
  const [confirmedSession, setConfirmedSession] = useState('')
  const inspectorAbortRef = useRef<AbortController | null>(null)
  const reading = useRef<{
    generation: number
    again: boolean
    hint?: { capturedUs: number; matches: (pair: TmuxInspectorSnapshot) => boolean }
  } | null>(null)
  const refreshInspectorFnRef = useRef<
    (target: string, params?: { background?: boolean; force?: boolean }) => Promise<void>
  >(async () => {})

  const [windows, setWindows] = useState<Array<WindowInfo>>(() => {
    const active = activeSession.trim()
    if (active === '') return []
    return (
      queryClient.getQueryData<TmuxInspectorSnapshot>(tmuxInspectorQueryKey(active))?.windows ?? []
    )
  })
  const [panes, setPanes] = useState<Array<PaneInfo>>(() => {
    const active = activeSession.trim()
    if (active === '') return []
    return (
      queryClient.getQueryData<TmuxInspectorSnapshot>(tmuxInspectorQueryKey(active))?.panes ?? []
    )
  })
  const [activeWindowIndexOverride, setActiveWindowIndexOverride] = useState<number | null>(null)
  const [activePaneIDOverride, setActivePaneIDOverride] = useState<string | null>(null)
  const [inspectorLoading, setInspectorLoading] = useState(false)
  const [inspectorError, setInspectorError] = useState('')
  const [inspectorSession, setInspectorSession] = useState(activeSession.trim())

  const windowsRef = useRef<Array<WindowInfo>>([])
  const panesRef = useRef<Array<PaneInfo>>([])
  const inspectorLoadingRef = useRef(false)
  const activeWindowOverrideRef = useRef<number | null>(null)
  const activePaneOverrideRef = useRef<string | null>(null)
  const pauseInput = useCallback(() => {
    inputSessionRef.current = ''
    inputSessionRef.generation = (inputSessionRef.generation ?? 0) + 1
    setConfirmedSession('')
    inspectorGenerationRef.current++
    inspectorLoadingRef.current = false
    setInspectorLoading(false)
  }, [inputSessionRef])
  const beginCommand = useCallback(
    (session: string, operationId: string, replaceSelection = false) => {
      if (
        !isCurrent(session) ||
        commandSessions.current.has(session) ||
        (!replaceSelection && inputSessionRef.current !== session)
      )
        return false
      pauseInput()
      commandSessions.current.set(session, operationId)
      return true
    },
    [isCurrent, inputSessionRef, pauseInput],
  )
  const refreshInspectorViaRef = useCallback(
    (target: string, params?: { background?: boolean; force?: boolean }) =>
      refreshInspectorFnRef.current(target, params),
    [],
  )

  const rename = useInspectorRename({
    isCurrent,
    api,
    setWindows,
    setPanes,
    setInspectorError,
    pushErrorToast,
    pushSuccessToast,
    refreshInspector: refreshInspectorViaRef,
  })

  const normalizedActiveSession = activeSession.trim()
  if (normalizedActiveSession !== inspectorSession) {
    setInspectorSession(normalizedActiveSession)
    setConfirmedSession('')
    rename.resetRenameDialogs()
    setInspectorError('')
    setInspectorLoading(false)
    setActiveWindowIndexOverride(null)
    setActivePaneIDOverride(null)
    if (normalizedActiveSession === '') {
      setWindows([])
      setPanes([])
    } else {
      const cached = queryClient.getQueryData<TmuxInspectorSnapshot>(
        tmuxInspectorQueryKey(normalizedActiveSession),
      )
      if (cached) {
        setWindows((previous) =>
          sameWindowProjection(previous, cached.windows) ? previous : cached.windows,
        )
        setPanes((previous) =>
          samePaneProjection(previous, cached.panes) ? previous : cached.panes,
        )
        setInspectorError('')
        setInspectorLoading(false)
      } else {
        setWindows([])
        setPanes([])
      }
    }
  }

  // Sync refs
  useEffect(() => {
    windowsRef.current = windows
  }, [windows])
  useEffect(() => {
    panesRef.current = panes
  }, [panes])
  useEffect(() => {
    inspectorLoadingRef.current = inspectorLoading
  }, [inspectorLoading])
  useEffect(() => {
    activeWindowOverrideRef.current = activeWindowIndexOverride
  }, [activeWindowIndexOverride])
  useEffect(() => {
    activePaneOverrideRef.current = activePaneIDOverride
  }, [activePaneIDOverride])

  const abortInFlightInspectorRefresh = useCallback(() => {
    inspectorAbortRef.current?.abort()
    inspectorAbortRef.current = null
  }, [])

  useLayoutEffect(() => {
    currentOwner.current = owner
    const commands = commandSessions.current
    inspectorLoadingRef.current = false
    inputSessionRef.current = ''
    inputSessionRef.generation = (inputSessionRef.generation ?? 0) + 1
    return () => {
      currentOwner.current = null
      if (commands.has(owner.session)) {
        queryClient.removeQueries({ queryKey: tmuxInspectorQueryKey(owner.session), exact: true })
      }
      inspectorGenerationRef.current += 1
      abortInFlightInspectorRefresh()
    }
  }, [abortInFlightInspectorRefresh, owner, inputSessionRef, queryClient])

  const restoreConfirmed = useCallback(
    (session: string) => {
      if (currentOwner.current?.session !== session) return
      const snapshot = queryClient.getQueryData<TmuxInspectorSnapshot>(
        tmuxInspectorQueryKey(session),
      )
      setWindows(snapshot?.windows ?? [])
      setPanes(snapshot?.panes ?? [])
      setActiveWindowIndexOverride(null)
      setActivePaneIDOverride(null)
    },
    [queryClient],
  )

  const clearPendingInspectorSessionState = useCallback(
    (session: string) => {
      commandSessions.current.delete(session)
      queryClient.removeQueries({ queryKey: tmuxInspectorQueryKey(session), exact: true })
      if (currentOwner.current?.session === session) {
        pauseInput()
        abortInFlightInspectorRefresh()
        restoreConfirmed(session)
      }
      clearPendingWindowCreatesForSession(pendingCreateWindowsRef.current, session)
      clearPendingWindowPaneFloorsForSession(pendingWindowPaneFloorsRef.current, session)
      for (const [operationId, operation] of pendingWindowCreateOpsRef.current) {
        if (operation.sessionName !== session) {
          continue
        }
        if (operation.timeoutId !== null) {
          window.clearTimeout(operation.timeoutId)
        }
        pendingWindowCreateOpsRef.current.delete(operationId)
      }
      for (const [operationId, operation] of pendingPaneSplitOpsRef.current) {
        if (operation.sessionName !== session) {
          continue
        }
        if (operation.timeoutId !== null) {
          window.clearTimeout(operation.timeoutId)
        }
        pendingPaneSplitOpsRef.current.delete(operationId)
      }
    },
    [queryClient, pauseInput, abortInFlightInspectorRefresh, restoreConfirmed],
  )

  const clearInspectorCreateTimeout = useCallback(
    (operations: Map<string, PendingInspectorOperation>, operationId: string) => {
      const operation = operations.get(operationId)
      if (!operation || operation.timeoutId === null) {
        return
      }
      window.clearTimeout(operation.timeoutId)
      operation.timeoutId = null
    },
    [],
  )

  const settlePendingInspectorOperation = useCallback(
    (operations: Map<string, PendingInspectorOperation>, operationId: string) => {
      const operation = operations.get(operationId)
      if (!operation || !operation.converged) {
        return
      }
      clearInspectorCreateTimeout(operations, operationId)
      operations.delete(operationId)
    },
    [clearInspectorCreateTimeout],
  )

  const markPendingInspectorOperationConverged = useCallback(
    (operations: Map<string, PendingInspectorOperation>, session: string, windowIndex: number) => {
      const name = session.trim()
      if (name === '' || !Number.isFinite(windowIndex) || windowIndex < 0) {
        return
      }
      const normalizedIndex = Math.trunc(windowIndex)
      for (const [operationId, operation] of operations) {
        if (operation.sessionName !== name || operation.windowIndex !== normalizedIndex) {
          continue
        }
        operations.set(operationId, { ...operation, converged: true })
        settlePendingInspectorOperation(operations, operationId)
      }
    },
    [settlePendingInspectorOperation],
  )

  const rollbackPendingInspectorOperation = useCallback(
    (
      operations: Map<string, PendingInspectorOperation>,
      descriptor: InspectorOperationDescriptor,
      operationId: string,
      message: string,
    ) => {
      const operation = operations.get(operationId)
      if (!operation) {
        return
      }
      clearInspectorCreateTimeout(operations, operationId)
      operations.delete(operationId)
      if (descriptor.dropsOptimisticWindow) {
        removePendingWindowCreate(
          pendingCreateWindowsRef.current,
          operation.sessionName,
          operation.windowIndex,
        )
      }
      clearPendingWindowPaneFloor(
        pendingWindowPaneFloorsRef.current,
        operation.sessionName,
        operation.windowIndex,
      )
      const token = commandSessions.current.get(operation.sessionName)
      if (token && token !== operationId) return
      commandSessions.current.delete(operation.sessionName)
      restoreConfirmed(operation.sessionName)
      if (operation.owner !== currentOwner.current) {
        void refreshInspectorFnRef.current(operation.sessionName, { background: true })
        return
      }
      setInspectorError(message)
      pushErrorToast(descriptor.toastTitle, message)
      void refreshInspectorFnRef.current(operation.sessionName, {
        background: true,
      })
      void refreshSessions()
    },
    [clearInspectorCreateTimeout, pushErrorToast, refreshSessions, restoreConfirmed],
  )

  const armPendingInspectorTimeout = useCallback(
    (
      operations: Map<string, PendingInspectorOperation>,
      descriptor: InspectorOperationDescriptor,
      operationId: string,
    ) => {
      const operation = operations.get(operationId)
      if (!operation || operation.timeoutId !== null) {
        return
      }
      operation.timeoutId = window.setTimeout(() => {
        void (async () => {
          const currentOperation = operations.get(operationId)
          if (!currentOperation) {
            return
          }
          await refreshInspectorFnRef.current(currentOperation.sessionName, {
            background: true,
          })
          await refreshSessions()
          const refreshedOperation = operations.get(operationId)
          if (!refreshedOperation) {
            return
          }
          if (refreshedOperation.converged) {
            clearInspectorCreateTimeout(operations, operationId)
            operations.delete(operationId)
            return
          }
          rollbackPendingInspectorOperation(
            operations,
            descriptor,
            operationId,
            descriptor.timeoutMessage,
          )
        })()
      }, inspectorCreateConvergenceTimeoutMs)
    },
    [clearInspectorCreateTimeout, refreshSessions, rollbackPendingInspectorOperation],
  )

  useEffect(() => {
    const pendingWindowCreateOps = pendingWindowCreateOpsRef.current
    const pendingPaneSplitOps = pendingPaneSplitOpsRef.current
    return () => {
      for (const operationId of pendingWindowCreateOps.keys()) {
        clearInspectorCreateTimeout(pendingWindowCreateOps, operationId)
      }
      for (const operationId of pendingPaneSplitOps.keys()) {
        clearInspectorCreateTimeout(pendingPaneSplitOps, operationId)
      }
      pendingWindowCreateOps.clear()
      pendingPaneSplitOps.clear()
    }
  }, [clearInspectorCreateTimeout])

  const mergeInspectorSnapshotWithPending = useCallback(
    (session: string, sourceWindows: Array<WindowInfo>, sourcePanes: Array<PaneInfo>) => {
      for (const op of pendingWindowCreateOpsRef.current.values()) {
        if (op.sessionName !== session || !op.createdId) continue
        const created = sourcePanes.find((p) => p.paneId === op.createdId)
        if (created && created.windowIndex !== op.windowIndex) {
          removePendingWindowCreate(pendingCreateWindowsRef.current, session, op.windowIndex)
          clearPendingWindowPaneFloor(pendingWindowPaneFloorsRef.current, session, op.windowIndex)
          markPendingInspectorOperationConverged(
            pendingWindowCreateOpsRef.current,
            session,
            op.windowIndex,
          )
        }
      }
      const merged = mergePendingInspectorSnapshot(session, sourceWindows, sourcePanes, {
        pendingWindowCreates: pendingCreateWindowsRef.current,
        pendingWindowPaneFloors: pendingWindowPaneFloorsRef.current,
      })
      for (const index of merged.confirmedWindowCreates) {
        removePendingWindowCreate(pendingCreateWindowsRef.current, session, index)
      }
      for (const index of merged.confirmedWindowPaneFloors) {
        clearPendingWindowPaneFloor(pendingWindowPaneFloorsRef.current, session, index)
        markPendingInspectorOperationConverged(pendingWindowCreateOpsRef.current, session, index)
        markPendingInspectorOperationConverged(pendingPaneSplitOpsRef.current, session, index)
      }
      return merged
    },
    [markPendingInspectorOperationConverged],
  )

  const applySessionActivityPatches = useCallback(
    (
      rawPatches: Array<SessionActivityPatch> | undefined,
      checkOnly = false,
    ): SessionPatchApplyResult => {
      const knownSessions = new Set(sessionsRef.current.map((item) => item.name.trim()))
      const trackedSessions = new Set<string>()
      const activeSessionName = tabsStateRef.current.activeSession.trim()
      if (activeSessionName !== '') {
        trackedSessions.add(activeSessionName)
      }
      for (const tab of tabsStateRef.current.openTabs) {
        const name = tab.trim()
        if (name !== '') {
          trackedSessions.add(name)
        }
      }

      const classified = classifySessionPatches(rawPatches, knownSessions, trackedSessions)
      const { hasInputPatches, hasUnknownSession, applicableNames } = classified

      const patchesByName = new Map<string, SessionActivityPatch>()
      if (Array.isArray(rawPatches)) {
        const applicable = new Set(applicableNames)
        for (const patch of rawPatches) {
          const name = patch.name?.trim() ?? ''
          if (applicable.has(name)) {
            patchesByName.set(name, patch)
          }
        }
      }
      if (patchesByName.size === 0) {
        return { hasInputPatches, applied: false, hasUnknownSession }
      }

      if (!checkOnly) setSessions((prev) => applySessionActivityPatchesToList(prev, patchesByName))
      const structureChanged = sessionsRef.current.some((s) => {
        const patch = patchesByName.get(s.name)
        return (
          !!patch &&
          !(patch.capturedUs && s.readStartedUs && patch.capturedUs < s.readStartedUs) &&
          (patch.user ?? '') === (s.user ?? '') &&
          ((patch.windows !== undefined && patch.windows !== s.windows) ||
            (patch.panes !== undefined && patch.panes !== s.panes))
        )
      })
      return { hasInputPatches, applied: true, hasUnknownSession, structureChanged }
    },
    [sessionsRef, setSessions, tabsStateRef],
  )

  const applyInspectorProjectionPatches = useCallback(
    (
      rawPatches: Array<InspectorSessionPatch> | undefined,
      source?: 'activity' | 'check',
    ): boolean => {
      if (!Array.isArray(rawPatches) || rawPatches.length === 0) {
        return false
      }

      const activeSessionName = tabsStateRef.current.activeSession.trim()
      if (activeSessionName === '') {
        return false
      }

      const targetPatch = rawPatches.find(
        (patch) => (patch.session?.trim() ?? '') === activeSessionName,
      )
      const account = sessionsRef.current.find((s) => s.name === activeSessionName)?.user ?? ''
      if (!targetPatch || (targetPatch.user ?? '') !== account) {
        return false
      }

      const key = tmuxInspectorQueryKey(activeSessionName)
      const snapshot = queryClient.getQueryData<TmuxInspectorSnapshot>(key)
      const windowPatch = parseSortedWindowProjections(targetPatch.windows ?? [], activeSessionName)
      const panePatch = parseSortedPaneProjections(targetPatch.panes ?? [], activeSessionName)
      const targetChanged = (pair: TmuxInspectorSnapshot) =>
        Boolean(
          (targetPatch.windows &&
            (windowPatch.length !== pair.windows.length ||
              windowPatch.some((w, i) => {
                const live = pair.windows[i]
                return (
                  live.index !== w.index ||
                  live.tmuxWindowId !== w.tmuxWindowId ||
                  live.active !== w.active
                )
              }))) ||
          (targetPatch.panes &&
            (panePatch.length !== pair.panes.length ||
              panePatch.some((p, i) => {
                const live = pair.panes[i]
                return (
                  live.paneId !== p.paneId ||
                  live.active !== p.active ||
                  live.windowIndex !== p.windowIndex
                )
              }))),
        )

      const current = reading.current
      const capturedUs = targetPatch.capturedUs ?? 0
      if (
        source === 'activity' &&
        current?.generation === inspectorGenerationRef.current &&
        (current.hint?.capturedUs ?? 0) <= capturedUs
      ) {
        current.hint = { capturedUs, matches: (pair) => !targetChanged(pair) }
      }
      if (!snapshot) return false
      const updateWindows = (items: Array<WindowInfo>) => {
        const next = mergeWindowActivity(items, windowPatch)
        return sameWindowProjection(items, next) ? items : next
      }
      const updatePanes = (items: Array<PaneInfo>) => {
        const next = mergePaneActivity(items, panePatch)
        return samePaneProjection(items, next) ? items : next
      }
      const updatedWindows = updateWindows(snapshot.windows)
      const updatedPanes = updatePanes(snapshot.panes)
      if (
        source !== 'check' &&
        (updatedWindows !== snapshot.windows || updatedPanes !== snapshot.panes)
      ) {
        queryClient.setQueryData(key, { ...snapshot, windows: updatedWindows, panes: updatedPanes })
        if (currentOwner.current?.session === activeSessionName) {
          setWindows(updateWindows)
          setPanes(updatePanes)
        }
      }
      if (
        commandSessions.current.has(activeSessionName) ||
        (targetPatch.capturedUs &&
          snapshot.readStartedUs &&
          targetPatch.capturedUs < snapshot.readStartedUs)
      )
        return false
      // Pause before the debounce interval. Title and unread changes alone
      // leave the confirmed input destination intact.
      const changedTarget = targetChanged(snapshot)
      if (source === 'activity' && changedTarget && inputSessionRef.current === activeSessionName)
        pauseInput()
      return (
        changedTarget ||
        windowPatch.some((w, i) => snapshot.windows[i]?.name !== w.name) ||
        panePatch.some((p, i) => snapshot.panes[i]?.title !== p.title)
      )
    },
    [queryClient, tabsStateRef, sessionsRef, inputSessionRef, pauseInput],
  )

  const refreshInspector = useCallback(
    async (target: string, params?: { background?: boolean; force?: boolean }) => {
      const session = target.trim()
      if (!isCurrent(session) || commandSessions.current.has(session)) return
      runtimeMetricsRef.current.inspectorRefreshCount += 1
      const bg = params?.background === true
      const force = params?.force === true
      const hasRenderableState = hasRenderableInspectorState(
        session,
        windowsRef.current,
        panesRef.current,
      )
      const optimisticRefresh = bg || hasRenderableState
      if (session === '') {
        abortInFlightInspectorRefresh()
        setWindows([])
        setPanes([])
        setActiveWindowIndexOverride(null)
        setActivePaneIDOverride(null)
        setInspectorError('')
        setInspectorLoading(false)
        inspectorLoadingRef.current = false
        return
      }
      // Skip if the session is being created — the creation flow will
      // call us explicitly (with force) after the POST succeeds.
      if (!force && pendingCreateSessionsRef.current.has(session)) {
        abortInFlightInspectorRefresh()
        return
      }
      if (!force && reading.current?.generation === inspectorGenerationRef.current) {
        reading.current.again = true
        return
      }
      if (shouldSkipInspectorRefresh(bg, inspectorLoadingRef.current)) {
        return
      }
      const gen = ++inspectorGenerationRef.current
      reading.current = { generation: gen, again: false }
      abortInFlightInspectorRefresh()
      const abortController = new AbortController()
      inspectorAbortRef.current = abortController
      if (!optimisticRefresh) {
        inspectorLoadingRef.current = true
        setInspectorLoading(true)
      }
      try {
        const base = `/api/tmux/sessions/${encodeURIComponent(session)}`
        const read = async () => {
          const signal = AbortSignal.any([abortController.signal, AbortSignal.timeout(10000)])
          const [w, p] = await Promise.all([
            api<WindowsResponse>(`${base}/windows`, { signal }),
            api<PanesResponse>(`${base}/panes`, { signal }),
          ])
          return liveInspectorSnapshot(session, w, p)
        }
        let pair
        try {
          pair = await read()
        } catch (error) {
          if (
            inputSessionRef.current === session ||
            isAbortError(error) ||
            gen !== inspectorGenerationRef.current ||
            !isLikelyTransientInspectorError(error instanceof Error ? error.message : '')
          )
            throw error
          pair = await read()
        }
        if (gen !== inspectorGenerationRef.current || reading.current?.again) return
        if (!pair) pair = await read()
        if (gen !== inspectorGenerationRef.current || reading.current?.again) return
        if (!pair) {
          inputSessionRef.current = ''
          inputSessionRef.generation = (inputSessionRef.generation ?? 0) + 1
          setConfirmedSession('')
          throw new Error('Live session details unavailable. Refresh to retry.')
        }
        const hint = reading.current?.hint
        if (hint && hint.capturedUs >= (pair.readStartedUs ?? 0) && !hint.matches(pair)) {
          reading.current!.again = true
          return
        }
        const { windows: parsedWindows, panes: parsedPanes } = pair
        const key = tmuxInspectorQueryKey(session)
        const confirmed = stabilizeWindows(
          queryClient.getQueryData<TmuxInspectorSnapshot>(key)?.windows ?? [],
          parsedWindows,
        )
        if (shouldCacheActiveInspectorSnapshot(session, confirmed, parsedPanes)) {
          queryClient.setQueryData<TmuxInspectorSnapshot>(key, {
            readStartedUs: pair.readStartedUs,
            windows: confirmed,
            panes: parsedPanes,
          })
        }
        const merged = mergeInspectorSnapshotWithPending(session, confirmed, parsedPanes)
        const stableWindows = stabilizeWindows(windowsRef.current, merged.windows)
        setInspectorError('')
        setWindows((prev) => (sameWindowProjection(prev, stableWindows) ? prev : stableWindows))
        setPanes((prev) => (samePaneProjection(prev, merged.panes) ? prev : merged.panes))

        const pending = merged.panes.some((p) => isPendingSplitPaneID(p.paneId))
        const selected = stableWindows.find((w) => w.active)
        if (!pending) {
          setActiveWindowIndexOverride(null)
          setActivePaneIDOverride(null)
          const ready =
            selected && merged.panes.some((p) => p.windowIndex === selected.index && p.active)
          inputSessionRef.current = ready ? session : ''
          setConfirmedSession(inputSessionRef.current)
        }
      } catch (error) {
        if (isAbortError(error)) return
        if (gen !== inspectorGenerationRef.current) return
        if (pendingCreateSessionsRef.current.has(session)) {
          return
        }
        const message = error instanceof Error ? error.message : 'failed to load session details'
        const unavailable = isTmuxBinaryMissingMessage(message)
        if (unavailable) {
          setTmuxUnavailable(true)
        }
        const shouldPreserveSnapshot =
          hasRenderableInspectorState(session, windowsRef.current, panesRef.current) &&
          !unavailable &&
          isLikelyTransientInspectorError(message)
        if (shouldPreserveSnapshot && inputSessionRef.current === session) {
          return
        }
        setInspectorError(formatInspectorErrorMessage(message))
      } finally {
        if (inspectorAbortRef.current === abortController) {
          inspectorAbortRef.current = null
        }
        if (gen === inspectorGenerationRef.current && !optimisticRefresh) {
          inspectorLoadingRef.current = false
          setInspectorLoading(false)
        }
        if (reading.current?.generation === gen) {
          const again = reading.current.again
          reading.current = null
          if (again && gen === inspectorGenerationRef.current)
            await refreshInspectorFnRef.current(session, { background: true, force: true })
        }
      }
    },
    [
      abortInFlightInspectorRefresh,
      api,
      isCurrent,
      mergeInspectorSnapshotWithPending,
      inputSessionRef,
      queryClient,
      runtimeMetricsRef,
      setTmuxUnavailable,
    ],
  )
  useEffect(() => {
    refreshInspectorFnRef.current = refreshInspector
  }, [refreshInspector])

  // Keep inspector in sync when user switches active session/tab.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      await Promise.resolve()
      if (!cancelled) {
        await refreshInspector(activeSession)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refreshInspector, activeSession])

  const mutations = useInspectorMutations({
    api,
    queryClient,
    owner,
    isCurrent,
    tabsStateRef,
    sessionsRef,
    panes,
    windowsRef,
    panesRef,
    commandSessions,
    restoreConfirmed,
    beginCommand,
    activeWindowOverrideRef,
    activePaneOverrideRef,

    pendingCreateWindowsRef,
    pendingWindowPaneFloorsRef,
    pendingWindowCreateOpsRef,
    pendingPaneSplitOpsRef,
    refreshInspectorFnRef,
    setSessions,
    setWindows,
    setPanes,
    setInspectorError,
    setActiveWindowIndexOverride,
    setActivePaneIDOverride,
    refreshInspector,
    refreshSessions,
    clearPendingInspectorSessionState,
    armPendingInspectorTimeout,
    rollbackPendingInspectorOperation,
    pushErrorToast,
    setConnection,
    dispatchTabs,
    closeCurrentSocket,
    resetTerminal,
  })

  return {
    // State
    pauseInput,
    inputReady: !!activeSession && confirmedSession === activeSession,
    beginCommand,
    finishCommand: mutations.finishCommand,
    windows,
    panes,
    activeWindowIndexOverride,
    activePaneIDOverride,
    inspectorLoading,
    inspectorError,
    renameWindowDialogOpen: rename.renameWindowDialogOpen,
    renameWindowValue: rename.renameWindowValue,
    renamePaneDialogOpen: rename.renamePaneDialogOpen,
    renamePaneValue: rename.renamePaneValue,
    // Refs (needed by other hooks)
    pendingCreateSessionsRef,
    // Actions
    refreshInspector,
    refreshLiveInspector: refreshInspectorViaRef,
    reorderWindows: mutations.reorderWindows,
    selectWindow: mutations.selectWindow,
    selectPane: mutations.selectPane,
    createWindow: mutations.createWindow,
    closeWindow: mutations.closeWindow,
    splitPane: mutations.splitPane,
    closePane: mutations.closePane,
    handleTmuxInspectorEvent: mutations.handleTmuxInspectorEvent,
    handleOpenRenameWindow: rename.handleOpenRenameWindow,
    handleSubmitRenameWindow: rename.handleSubmitRenameWindow,
    handleOpenRenamePane: rename.handleOpenRenamePane,
    handleSubmitRenamePane: rename.handleSubmitRenamePane,
    setRenameWindowDialogOpen: rename.setRenameWindowDialogOpen,
    setRenameWindowTarget: rename.setRenameWindowTarget,
    setRenameWindowValue: rename.setRenameWindowValue,
    setRenamePaneDialogOpen: rename.setRenamePaneDialogOpen,
    setRenamePaneTarget: rename.setRenamePaneTarget,
    setRenamePaneValue: rename.setRenamePaneValue,
    setActiveWindowIndexOverride,
    setActivePaneIDOverride,
    applySessionActivityPatches,
    applyInspectorProjectionPatches,
    clearPendingInspectorSessionState,
  }
}
