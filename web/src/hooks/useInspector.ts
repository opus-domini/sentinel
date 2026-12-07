import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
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
} from '@/lib/tmuxInspectorProjection'
import {
  clearPendingPaneClosesForSession,
  clearPendingWindowClosesForSession,
  clearPendingWindowCreatesForSession,
  clearPendingWindowPaneFloor,
  clearPendingWindowPaneFloorsForSession,
  mergePendingInspectorSnapshot,
  removePendingPaneClose,
  removePendingWindowClose,
  removePendingWindowCreate,
} from '@/lib/tmuxInspectorOptimistic'

type UseInspectorOptions = {
  api: ApiFunction
  tabsStateRef: TabsStateRef
  sessionsRef: React.MutableRefObject<Array<Session>>
  runtimeMetricsRef: React.MutableRefObject<RuntimeMetrics>
  activeSession: string
  setTmuxUnavailable: (unavailable: boolean) => void
  setSessions: React.Dispatch<React.SetStateAction<Array<Session>>>
  refreshSessions: () => Promise<void>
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
  const inspectorGenerationRef = useRef(0)
  const pendingCreateSessionsRef = useRef(new Map<string, string>())
  const pendingKillSessionsRef = useRef(new Set<string>())
  const pendingCreateWindowsRef = useRef(new Map<string, Set<number>>())
  const pendingCloseWindowsRef = useRef(new Map<string, Set<number>>())
  const pendingClosePanesRef = useRef(new Map<string, Set<string>>())
  const pendingWindowPaneFloorsRef = useRef(new Map<string, Map<number, number>>())
  const pendingWindowCreateOpsRef = useRef(new Map<string, PendingInspectorOperation>())
  const pendingPaneSplitOpsRef = useRef(new Map<string, PendingInspectorOperation>())
  const pendingSelectMutationKindRef = useRef<'window' | 'pane' | null>(null)
  const inspectorAbortRef = useRef<AbortController | null>(null)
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
  // Tracks in-flight selectWindow / selectPane API calls. While > 0, the
  // server state may be stale relative to the optimistic override.
  const selectInFlightRef = useRef(0)

  const refreshInspectorViaRef = useCallback(
    (target: string, params?: { background?: boolean; force?: boolean }) =>
      refreshInspectorFnRef.current(target, params),
    [],
  )

  const rename = useInspectorRename({
    api,
    setWindows,
    setPanes,
    setInspectorError,
    setConnection,
    pushErrorToast,
    pushSuccessToast,
    refreshInspector: refreshInspectorViaRef,
  })

  const normalizedActiveSession = activeSession.trim()
  if (normalizedActiveSession !== inspectorSession) {
    setInspectorSession(normalizedActiveSession)
    rename.resetRenameDialogs()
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

  useEffect(() => abortInFlightInspectorRefresh, [abortInFlightInspectorRefresh])

  // Cache inspector snapshot
  useEffect(() => {
    const active = activeSession.trim()
    if (!shouldCacheActiveInspectorSnapshot(active, windows, panes)) {
      return
    }
    queryClient.setQueryData<TmuxInspectorSnapshot>(tmuxInspectorQueryKey(active), {
      windows,
      panes,
    })
  }, [panes, queryClient, activeSession, windows])

  const clearPendingInspectorSessionState = useCallback((session: string) => {
    clearPendingWindowCreatesForSession(pendingCreateWindowsRef.current, session)
    clearPendingWindowClosesForSession(pendingCloseWindowsRef.current, session)
    clearPendingPaneClosesForSession(pendingClosePanesRef.current, session)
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
  }, [])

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
      if (!operation || !operation.eventSeen || !operation.converged) {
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
      setInspectorError(message)
      pushErrorToast(descriptor.toastTitle, message)
      void refreshInspectorFnRef.current(operation.sessionName, {
        background: true,
      })
      void refreshSessions()
    },
    [clearInspectorCreateTimeout, pushErrorToast, refreshSessions],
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
      const merged = mergePendingInspectorSnapshot(session, sourceWindows, sourcePanes, {
        pendingWindowCreates: pendingCreateWindowsRef.current,
        pendingWindowCloses: pendingCloseWindowsRef.current,
        pendingPaneCloses: pendingClosePanesRef.current,
        pendingWindowPaneFloors: pendingWindowPaneFloorsRef.current,
        optimisticVisibleWindowBaseline: Math.max(
          0,
          sourceWindows.filter((windowInfo) => windowInfo.session === session).length -
            (pendingCreateWindowsRef.current.get(session)?.size ?? 0),
        ),
      })
      for (const index of merged.confirmedWindowCreates) {
        removePendingWindowCreate(pendingCreateWindowsRef.current, session, index)
      }
      for (const index of merged.confirmedWindowCloses) {
        removePendingWindowClose(pendingCloseWindowsRef.current, session, index)
      }
      for (const paneID of merged.confirmedPaneCloses) {
        removePendingPaneClose(pendingClosePanesRef.current, session, paneID)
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
    (rawPatches: Array<SessionActivityPatch> | undefined): SessionPatchApplyResult => {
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

      setSessions((prev) => applySessionActivityPatchesToList(prev, patchesByName))
      return { hasInputPatches, applied: true, hasUnknownSession }
    },
    [sessionsRef, setSessions, tabsStateRef],
  )

  const applyInspectorProjectionPatches = useCallback(
    (rawPatches: Array<InspectorSessionPatch> | undefined): boolean => {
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
      if (!targetPatch) {
        return false
      }

      const nextWindows = Array.isArray(targetPatch.windows)
        ? stabilizeWindows(
            windowsRef.current,
            parseSortedWindowProjections(targetPatch.windows, activeSessionName),
          )
        : null
      const nextPanes = Array.isArray(targetPatch.panes)
        ? parseSortedPaneProjections(targetPatch.panes, activeSessionName)
        : null

      if (nextWindows === null && nextPanes === null) {
        return false
      }

      const merged = mergeInspectorSnapshotWithPending(
        activeSessionName,
        nextWindows ?? windowsRef.current,
        nextPanes ?? panesRef.current,
      )
      const stableWindows = stabilizeWindows(windowsRef.current, merged.windows)
      queryClient.setQueryData<TmuxInspectorSnapshot>(tmuxInspectorQueryKey(activeSessionName), {
        windows: stableWindows,
        panes: merged.panes,
      })

      setWindows((prev) => {
        if (tabsStateRef.current.activeSession.trim() !== activeSessionName) return prev
        return sameWindowProjection(prev, stableWindows) ? prev : stableWindows
      })
      setPanes((prev) => {
        if (tabsStateRef.current.activeSession.trim() !== activeSessionName) return prev
        return samePaneProjection(prev, merged.panes) ? prev : merged.panes
      })

      if (tabsStateRef.current.activeSession.trim() !== activeSessionName) {
        return false
      }

      const windowOverride = activeWindowOverrideRef.current
      if (
        windowOverride !== null &&
        !stableWindows.some((windowInfo) => windowInfo.index === windowOverride)
      ) {
        setActiveWindowIndexOverride(null)
      }

      const paneOverride = activePaneOverrideRef.current
      if (
        paneOverride !== null &&
        !merged.panes.some((paneInfo) => paneInfo.paneId === paneOverride)
      ) {
        setActivePaneIDOverride(null)
      }

      return true
    },
    [mergeInspectorSnapshotWithPending, queryClient, tabsStateRef],
  )

  const refreshInspector = useCallback(
    async (target: string, params?: { background?: boolean; force?: boolean }) => {
      runtimeMetricsRef.current.inspectorRefreshCount += 1
      const session = target.trim()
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
      if (shouldSkipInspectorRefresh(bg, inspectorLoadingRef.current)) {
        return
      }
      const gen = ++inspectorGenerationRef.current
      abortInFlightInspectorRefresh()
      const abortController = new AbortController()
      inspectorAbortRef.current = abortController
      if (!optimisticRefresh) {
        inspectorLoadingRef.current = true
        setInspectorLoading(true)
      }
      try {
        const windowsResponse = await api<WindowsResponse>(
          `/api/tmux/sessions/${encodeURIComponent(session)}/windows`,
          { signal: abortController.signal },
        )
        if (gen !== inspectorGenerationRef.current) {
          return
        }
        const panesResponse = await api<PanesResponse>(
          `/api/tmux/sessions/${encodeURIComponent(session)}/panes`,
          { signal: abortController.signal },
        )
        if (gen !== inspectorGenerationRef.current) {
          return
        }
        const parsedWindows = Array.isArray(windowsResponse.windows)
          ? parseSortedWindowProjections(windowsResponse.windows, session)
          : []
        const parsedPanes = Array.isArray(panesResponse.panes)
          ? parseSortedPaneProjections(panesResponse.panes, session)
          : []
        const merged = mergeInspectorSnapshotWithPending(session, parsedWindows, parsedPanes)
        const stableWindows = stabilizeWindows(windowsRef.current, merged.windows)
        queryClient.setQueryData<TmuxInspectorSnapshot>(tmuxInspectorQueryKey(session), {
          windows: stableWindows,
          panes: merged.panes,
        })
        setInspectorError('')
        setWindows((prev) => (sameWindowProjection(prev, stableWindows) ? prev : stableWindows))
        setPanes((prev) => (samePaneProjection(prev, merged.panes) ? prev : merged.panes))

        const windowOverride = activeWindowOverrideRef.current
        const paneOverride = activePaneOverrideRef.current
        const fetchedActiveWindow =
          stableWindows.find((windowInfo) => windowInfo.active)?.index ?? null
        const fetchedActivePane = merged.panes.find((paneInfo) => paneInfo.active)?.paneId ?? null

        const keepWindowOverride =
          windowOverride !== null &&
          selectInFlightRef.current > 0 &&
          fetchedActiveWindow !== windowOverride &&
          stableWindows.some((windowInfo) => windowInfo.index === windowOverride)
        const keepPaneOverride =
          pendingSelectMutationKindRef.current === 'pane' &&
          paneOverride !== null &&
          selectInFlightRef.current > 0 &&
          fetchedActivePane !== paneOverride &&
          merged.panes.some((paneInfo) => paneInfo.paneId === paneOverride)

        if (!keepWindowOverride) {
          setActiveWindowIndexOverride(null)
        }
        if (!keepPaneOverride) {
          setActivePaneIDOverride(null)
        }
        if (!keepWindowOverride && !keepPaneOverride) {
          pendingSelectMutationKindRef.current = null
          if (selectInFlightRef.current > 0) {
            selectInFlightRef.current = 0
          }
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
        if (shouldPreserveSnapshot) {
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
      }
    },
    [
      abortInFlightInspectorRefresh,
      api,
      mergeInspectorSnapshotWithPending,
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
    tabsStateRef,
    windows,
    panes,
    windowsRef,
    panesRef,
    inspectorGenerationRef,
    inspectorLoadingRef,
    activeWindowOverrideRef,
    activePaneOverrideRef,
    selectInFlightRef,
    pendingSelectMutationKindRef,
    pendingKillSessionsRef,
    pendingCreateWindowsRef,
    pendingCloseWindowsRef,
    pendingClosePanesRef,
    pendingWindowPaneFloorsRef,
    pendingWindowCreateOpsRef,
    pendingPaneSplitOpsRef,
    refreshInspectorFnRef,
    setSessions,
    setWindows,
    setPanes,
    setInspectorLoading,
    setInspectorError,
    setActiveWindowIndexOverride,
    setActivePaneIDOverride,
    refreshInspector,
    refreshSessions,
    clearPendingInspectorSessionState,
    armPendingInspectorTimeout,
    settlePendingInspectorOperation,
    rollbackPendingInspectorOperation,
    pushErrorToast,
    setConnection,
    dispatchTabs,
    closeCurrentSocket,
    resetTerminal,
  })

  return {
    // State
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
    pendingKillSessionsRef,
    // Actions
    refreshInspector,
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
