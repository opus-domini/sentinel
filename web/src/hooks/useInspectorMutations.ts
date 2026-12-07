import { useCallback } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { ConnectionState, PaneInfo, Session, WindowInfo } from '@/types'
import type {
  ApiFunction,
  DispatchTabs,
  TabsStateRef,
  TmuxInspectorUpdatedPayload,
} from './tmuxTypes'
import { tmuxInspectorQueryKey } from '@/lib/tmuxQueryCache'
import { moveSidebarItem } from '@/lib/sessionSidebarOrder'
import { createTmuxOperationId } from '@/lib/tmuxOperationId'
import { deriveTmuxCloseTransition } from '@/lib/tmuxCloseTransition'
import {
  addPendingPaneClose,
  addPendingWindowClose,
  addPendingWindowCreate,
  buildPendingSplitPaneID,
  clearPendingWindowPaneFloor,
  isPendingSplitPaneID,
  removePendingPaneClose,
  removePendingWindowClose,
  removePendingWindowCreate,
  setPendingWindowPaneFloor,
} from '@/lib/tmuxInspectorOptimistic'

// Window creation and pane splitting run the same optimistic protocol: record
// the operation, arm a timeout, mark convergence, settle once both the HTTP
// reply and the correlated event have landed, or roll back.
export type PendingInspectorOperation = {
  operationId: string
  sessionName: string
  windowIndex: number
  eventSeen: boolean
  converged: boolean
  timeoutId: number | null
}

// The two kinds differ only in how a failure is announced and whether rolling
// back also drops the optimistic window (a split happens inside a window that
// already exists, so it must leave it alone).
export type InspectorOperationDescriptor = {
  toastTitle: string
  timeoutMessage: string
  dropsOptimisticWindow: boolean
}

const windowCreateOperation: InspectorOperationDescriptor = {
  toastTitle: 'New Window',
  timeoutMessage: 'timed out waiting for window creation confirmation',
  dropsOptimisticWindow: true,
}

const paneSplitOperation: InspectorOperationDescriptor = {
  toastTitle: 'Split Pane',
  timeoutMessage: 'timed out waiting for pane split confirmation',
  dropsOptimisticWindow: false,
}

type UseInspectorMutationsOptions = {
  api: ApiFunction
  queryClient: QueryClient
  tabsStateRef: TabsStateRef
  windows: Array<WindowInfo>
  panes: Array<PaneInfo>
  windowsRef: React.MutableRefObject<Array<WindowInfo>>
  panesRef: React.MutableRefObject<Array<PaneInfo>>
  inspectorGenerationRef: React.MutableRefObject<number>
  inspectorLoadingRef: React.MutableRefObject<boolean>
  activeWindowOverrideRef: React.MutableRefObject<number | null>
  activePaneOverrideRef: React.MutableRefObject<string | null>
  selectInFlightRef: React.MutableRefObject<number>
  pendingSelectMutationKindRef: React.MutableRefObject<'window' | 'pane' | null>
  pendingKillSessionsRef: React.MutableRefObject<Set<string>>
  pendingCreateWindowsRef: React.MutableRefObject<Map<string, Set<number>>>
  pendingCloseWindowsRef: React.MutableRefObject<Map<string, Set<number>>>
  pendingClosePanesRef: React.MutableRefObject<Map<string, Set<string>>>
  pendingWindowPaneFloorsRef: React.MutableRefObject<Map<string, Map<number, number>>>
  pendingWindowCreateOpsRef: React.MutableRefObject<Map<string, PendingInspectorOperation>>
  pendingPaneSplitOpsRef: React.MutableRefObject<Map<string, PendingInspectorOperation>>
  refreshInspectorFnRef: React.MutableRefObject<
    (target: string, params?: { background?: boolean; force?: boolean }) => Promise<void>
  >
  setSessions: React.Dispatch<React.SetStateAction<Array<Session>>>
  setWindows: React.Dispatch<React.SetStateAction<Array<WindowInfo>>>
  setPanes: React.Dispatch<React.SetStateAction<Array<PaneInfo>>>
  setInspectorLoading: React.Dispatch<React.SetStateAction<boolean>>
  setInspectorError: React.Dispatch<React.SetStateAction<string>>
  setActiveWindowIndexOverride: React.Dispatch<React.SetStateAction<number | null>>
  setActivePaneIDOverride: React.Dispatch<React.SetStateAction<string | null>>
  refreshInspector: (
    target: string,
    params?: { background?: boolean; force?: boolean },
  ) => Promise<void>
  refreshSessions: () => Promise<void>
  clearPendingInspectorSessionState: (session: string) => void
  armPendingInspectorTimeout: (
    operations: Map<string, PendingInspectorOperation>,
    descriptor: InspectorOperationDescriptor,
    operationId: string,
  ) => void
  settlePendingInspectorOperation: (
    operations: Map<string, PendingInspectorOperation>,
    operationId: string,
  ) => void
  rollbackPendingInspectorOperation: (
    operations: Map<string, PendingInspectorOperation>,
    descriptor: InspectorOperationDescriptor,
    operationId: string,
    message: string,
  ) => void
  pushErrorToast: (title: string, message: string) => void
  setConnection: (state: ConnectionState, detail: string, session?: string) => void
  dispatchTabs: DispatchTabs
  closeCurrentSocket: (reason: string, session?: string) => void
  resetTerminal: (session?: string) => void
}

export function useInspectorMutations(options: UseInspectorMutationsOptions) {
  const {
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
  } = options

  const reorderWindows = useCallback(
    (activeWindowID: string, overWindowID: string) => {
      const active = tabsStateRef.current.activeSession
      if (!active) return

      const orderedWindows = [...windowsRef.current].sort((left, right) => left.index - right.index)
      if (orderedWindows.length < 2) {
        return
      }

      const currentOrder = orderedWindows.map((windowInfo) =>
        (windowInfo.tmuxWindowId ?? '').trim(),
      )
      if (currentOrder.some((windowID) => windowID === '')) {
        pushErrorToast('Reorder Windows', 'window order is not ready yet; refresh and try again')
        return
      }

      const nextOrder = moveSidebarItem(currentOrder, activeWindowID, overWindowID)
      if (nextOrder === currentOrder) {
        return
      }

      setInspectorError('')
      void api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/windows/order`, {
        method: 'PATCH',
        body: JSON.stringify({ windowIds: nextOrder }),
      })
        .then(() => {
          void refreshInspector(active, { background: true })
        })
        .catch((error) => {
          const msg = error instanceof Error ? error.message : 'failed to reorder windows'
          setInspectorError(msg)
          pushErrorToast('Reorder Windows', msg)
          void refreshInspector(active, { background: true })
        })
    },
    [api, pushErrorToast, refreshInspector, setInspectorError, tabsStateRef, windowsRef],
  )

  const selectWindow = useCallback(
    (windowIndex: number) => {
      const active = tabsStateRef.current.activeSession
      if (!active) return
      if (activeWindowOverrideRef.current === windowIndex) return
      setInspectorError('')
      // Bump generation to invalidate any in-flight refreshInspector that
      // might carry stale data from before the user's click.
      inspectorGenerationRef.current += 1
      // If a foreground refresh was in-flight, its finally block will skip
      // the loading clear (gen mismatch).  Reset loading here to prevent
      // the WindowStrip from being stuck on skeleton loaders.
      if (inspectorLoadingRef.current) {
        inspectorLoadingRef.current = false
        setInspectorLoading(false)
      }
      pendingSelectMutationKindRef.current = 'window'
      selectInFlightRef.current += 1
      setActiveWindowIndexOverride(windowIndex)
      const preferredPaneID =
        panes.find((p) => p.windowIndex === windowIndex && p.active)?.paneId ??
        panes.find((p) => p.windowIndex === windowIndex)?.paneId ??
        null
      setActivePaneIDOverride(preferredPaneID)
      setWindows((prev) => prev.map((w) => ({ ...w, active: w.index === windowIndex })))
      if (preferredPaneID !== null)
        setPanes((prev) => prev.map((p) => ({ ...p, active: p.paneId === preferredPaneID })))
      const gen = selectInFlightRef.current
      void api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/select-window`, {
        method: 'POST',
        body: JSON.stringify({ index: windowIndex }),
      })
        .then(() => {
          // Prompt refresh so the override is confirmed without waiting for
          // the next watchtower event.  selectInFlightRef stays > 0 until
          // refreshInspector sees the server has caught up.
          void refreshInspector(active, { background: true })
        })
        .catch((error) => {
          if (selectInFlightRef.current === gen) selectInFlightRef.current = 0
          pendingSelectMutationKindRef.current = null
          const msg = error instanceof Error ? error.message : 'failed to switch window'
          setInspectorError(msg)
          pushErrorToast('Switch Window', msg)
          setActiveWindowIndexOverride(null)
          setActivePaneIDOverride(null)
          void refreshInspector(active, { background: true })
        })
    },
    [
      activeWindowOverrideRef,
      api,
      inspectorGenerationRef,
      inspectorLoadingRef,
      panes,
      pendingSelectMutationKindRef,
      pushErrorToast,
      refreshInspector,
      selectInFlightRef,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
      setInspectorLoading,
      setPanes,
      setWindows,
      tabsStateRef,
    ],
  )

  const selectPane = useCallback(
    (paneID: string) => {
      const active = tabsStateRef.current.activeSession
      if (!active || !paneID.trim()) return
      if (isPendingSplitPaneID(paneID)) return
      if (activePaneOverrideRef.current === paneID) return
      const paneInfo = panes.find((p) => p.paneId === paneID)
      setInspectorError('')
      inspectorGenerationRef.current += 1
      if (inspectorLoadingRef.current) {
        inspectorLoadingRef.current = false
        setInspectorLoading(false)
      }
      pendingSelectMutationKindRef.current = 'pane'
      selectInFlightRef.current += 1
      setActivePaneIDOverride(paneID)
      if (paneInfo) setActiveWindowIndexOverride(paneInfo.windowIndex)
      setPanes((prev) => prev.map((p) => ({ ...p, active: p.paneId === paneID })))
      if (paneInfo)
        setWindows((prev) => prev.map((w) => ({ ...w, active: w.index === paneInfo.windowIndex })))
      const gen = selectInFlightRef.current
      void api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/select-pane`, {
        method: 'POST',
        body: JSON.stringify({ paneId: paneID }),
      })
        .then(() => {
          void refreshInspector(active, { background: true })
        })
        .catch((error) => {
          if (selectInFlightRef.current === gen) selectInFlightRef.current = 0
          pendingSelectMutationKindRef.current = null
          const msg = error instanceof Error ? error.message : 'failed to switch pane'
          setInspectorError(msg)
          pushErrorToast('Switch Pane', msg)
          setActiveWindowIndexOverride(null)
          setActivePaneIDOverride(null)
          void refreshInspector(active, { background: true })
        })
    },
    [
      activePaneOverrideRef,
      api,
      inspectorGenerationRef,
      inspectorLoadingRef,
      panes,
      pendingSelectMutationKindRef,
      pushErrorToast,
      refreshInspector,
      selectInFlightRef,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
      setInspectorLoading,
      setPanes,
      setWindows,
      tabsStateRef,
    ],
  )

  const createWindow = useCallback(async () => {
    const active = tabsStateRef.current.activeSession
    if (!active) return

    const currentWindows = windowsRef.current.filter((windowInfo) => windowInfo.session === active)
    const changedAt = new Date().toISOString()
    const nextIdx =
      currentWindows.reduce((highest, windowInfo) => {
        return Math.max(highest, windowInfo.index)
      }, -1) + 1
    const pendingPaneID = buildPendingSplitPaneID(active, nextIdx, 0)
    const operationId = createTmuxOperationId('window-create')

    removePendingWindowClose(pendingCloseWindowsRef.current, active, nextIdx)
    addPendingWindowCreate(pendingCreateWindowsRef.current, active, nextIdx)
    setPendingWindowPaneFloor(pendingWindowPaneFloorsRef.current, active, nextIdx, 1)
    pendingWindowCreateOpsRef.current.set(operationId, {
      operationId,
      sessionName: active,
      windowIndex: nextIdx,
      eventSeen: false,
      converged: false,
      timeoutId: null,
    })

    setInspectorError('')
    setSessions((prev) =>
      prev.map((item) =>
        item.name === active
          ? {
              ...item,
              windows: item.windows + 1,
              panes: item.panes + 1,
              activityAt: changedAt,
            }
          : item,
      ),
    )
    setWindows((prev) => [
      ...prev
        .filter((windowInfo) => windowInfo.index !== nextIdx)
        .map((windowInfo) => ({ ...windowInfo, active: false })),
      {
        session: active,
        index: nextIdx,
        name: 'new',
        displayName: 'new',
        tmuxWindowId: undefined,
        active: true,
        panes: 1,
      },
    ])
    setPanes((prev) => [
      ...prev
        .filter((paneInfo) => paneInfo.paneId !== pendingPaneID)
        .map((paneInfo) => ({ ...paneInfo, active: false })),
      {
        session: active,
        windowIndex: nextIdx,
        paneIndex: 0,
        paneId: pendingPaneID,
        title: 'new',
        active: true,
        tty: '',
        hasUnread: false,
      },
    ])
    setActiveWindowIndexOverride(nextIdx)
    setActivePaneIDOverride(pendingPaneID)

    try {
      await api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/new-window`, {
        method: 'POST',
        body: JSON.stringify({ operationId }),
      })
      armPendingInspectorTimeout(
        pendingWindowCreateOpsRef.current,
        windowCreateOperation,
        operationId,
      )
      settlePendingInspectorOperation(pendingWindowCreateOpsRef.current, operationId)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'failed to create window'
      rollbackPendingInspectorOperation(
        pendingWindowCreateOpsRef.current,
        windowCreateOperation,
        operationId,
        message,
      )
    }
  }, [
    api,
    armPendingInspectorTimeout,
    pendingCloseWindowsRef,
    pendingCreateWindowsRef,
    pendingWindowCreateOpsRef,
    pendingWindowPaneFloorsRef,
    rollbackPendingInspectorOperation,
    setActivePaneIDOverride,
    setActiveWindowIndexOverride,
    setInspectorError,
    setPanes,
    setSessions,
    settlePendingInspectorOperation,
    setWindows,
    tabsStateRef,
    windowsRef,
  ])

  const finalizeEndedSession = useCallback(
    (session: string, reason: string) => {
      pendingKillSessionsRef.current.add(session)
      clearPendingInspectorSessionState(session)
      queryClient.removeQueries({ queryKey: tmuxInspectorQueryKey(session), exact: true })
      setSessions((prev) => prev.filter((item) => item.name !== session))
      setWindows([])
      setPanes([])
      setActiveWindowIndexOverride(null)
      setActivePaneIDOverride(null)
      // Reached after an await, so the session that ended may no longer be the
      // active one — name it explicitly instead of tearing down whatever is.
      closeCurrentSocket(reason, session)
      resetTerminal(session)
      dispatchTabs({ type: 'close', session })
      setConnection('disconnected', reason, session)
      void refreshSessions()
    },
    [
      clearPendingInspectorSessionState,
      closeCurrentSocket,
      dispatchTabs,
      pendingKillSessionsRef,
      queryClient,
      refreshSessions,
      resetTerminal,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setConnection,
      setPanes,
      setSessions,
      setWindows,
    ],
  )

  const closeWindow = useCallback(
    (windowIndex: number) => {
      const active = tabsStateRef.current.activeSession
      if (!active) return
      const currentWindows = windowsRef.current.filter(
        (windowInfo) => windowInfo.session === active,
      )
      const currentPanes = panesRef.current.filter((paneInfo) => paneInfo.session === active)
      const changedAt = new Date().toISOString()
      const transition = deriveTmuxCloseTransition(
        currentWindows,
        currentPanes,
        activeWindowOverrideRef.current,
        activePaneOverrideRef.current,
        { type: 'window', windowIndex },
      )
      if (!transition.removed) return

      const killWindow = () => {
        return api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/kill-window`, {
          method: 'POST',
          body: JSON.stringify({ index: windowIndex }),
        })
      }

      const refreshAfterFailure = () => {
        void refreshInspector(active, { background: true })
        void refreshSessions()
      }

      const handleLastWindowCloseError = (error: unknown) => {
        const msg = error instanceof Error ? error.message : 'failed to close window'
        setInspectorError(msg)
        pushErrorToast('Kill Window', msg)
        refreshAfterFailure()
      }

      setInspectorError('')
      if (transition.sessionEnded) {
        void killWindow()
          .then(() => finalizeEndedSession(active, 'last window closed'))
          .catch(handleLastWindowCloseError)
        return
      }
      removePendingWindowCreate(pendingCreateWindowsRef.current, active, windowIndex)
      addPendingWindowClose(pendingCloseWindowsRef.current, active, windowIndex)
      clearPendingWindowPaneFloor(pendingWindowPaneFloorsRef.current, active, windowIndex)
      setSessions((prev) =>
        prev.map((item) =>
          item.name === active
            ? {
                ...item,
                windows: Math.max(0, item.windows - 1),
                panes: Math.max(0, item.panes - Math.max(1, transition.removedPaneCount)),
                activityAt: changedAt,
              }
            : item,
        ),
      )
      setWindows(transition.windows)
      setPanes(transition.panes)
      setActiveWindowIndexOverride(transition.activeWindowIndex)
      setActivePaneIDOverride(transition.activePaneID)
      void killWindow()
        .then(() => {
          removePendingWindowClose(pendingCloseWindowsRef.current, active, windowIndex)
          void refreshInspector(active, { background: true })
          void refreshSessions()
        })
        .catch((error) => {
          removePendingWindowClose(pendingCloseWindowsRef.current, active, windowIndex)
          const msg = error instanceof Error ? error.message : 'failed to close window'
          setInspectorError(msg)
          pushErrorToast('Kill Window', msg)
          void refreshInspector(active, { background: true })
          void refreshSessions()
        })
    },
    [
      activePaneOverrideRef,
      activeWindowOverrideRef,
      api,
      finalizeEndedSession,
      panesRef,
      pendingCloseWindowsRef,
      pendingCreateWindowsRef,
      pendingWindowPaneFloorsRef,
      pushErrorToast,
      refreshInspector,
      refreshSessions,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
      setPanes,
      setSessions,
      setWindows,
      tabsStateRef,
      windowsRef,
    ],
  )

  const closePane = useCallback(
    (paneID: string) => {
      const active = tabsStateRef.current.activeSession
      if (!active || !paneID.trim()) return
      if (isPendingSplitPaneID(paneID)) return
      const changedAt = new Date().toISOString()
      addPendingPaneClose(pendingClosePanesRef.current, active, paneID)
      const transition = deriveTmuxCloseTransition(
        windows,
        panes,
        activeWindowOverrideRef.current,
        activePaneOverrideRef.current,
        { type: 'pane', paneID },
      )
      if (!transition.removed) {
        removePendingPaneClose(pendingClosePanesRef.current, active, paneID)
        return
      }
      const removedWindowIndex = transition.removedWindowIndex
      if (removedWindowIndex !== null) {
        removePendingWindowCreate(pendingCreateWindowsRef.current, active, removedWindowIndex)
        addPendingWindowClose(pendingCloseWindowsRef.current, active, removedWindowIndex)
        clearPendingWindowPaneFloor(pendingWindowPaneFloorsRef.current, active, removedWindowIndex)
      }
      setInspectorError('')
      const killPane = () =>
        api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/kill-pane`, {
          method: 'POST',
          body: JSON.stringify({ paneId: paneID }),
        })

      if (transition.sessionEnded) {
        void killPane()
          .then(() => finalizeEndedSession(active, 'last pane closed'))
          .catch((error) => {
            removePendingPaneClose(pendingClosePanesRef.current, active, paneID)
            if (removedWindowIndex !== null) {
              removePendingWindowClose(pendingCloseWindowsRef.current, active, removedWindowIndex)
            }
            const msg = error instanceof Error ? error.message : 'failed to close pane'
            setInspectorError(msg)
            pushErrorToast('Kill Pane', msg)
            void refreshInspector(active, { background: true })
            void refreshSessions()
          })
        return
      }

      setSessions((prev) =>
        prev.map((item) =>
          item.name === active
            ? {
                ...item,
                panes: Math.max(0, item.panes - 1),
                windows: removedWindowIndex !== null ? Math.max(0, item.windows - 1) : item.windows,
                activityAt: changedAt,
              }
            : item,
        ),
      )
      setWindows(transition.windows)
      setPanes(transition.panes)
      setActiveWindowIndexOverride(transition.activeWindowIndex)
      setActivePaneIDOverride(transition.activePaneID)
      void killPane()
        .then(() => {
          removePendingPaneClose(pendingClosePanesRef.current, active, paneID)
          if (removedWindowIndex !== null) {
            removePendingWindowClose(pendingCloseWindowsRef.current, active, removedWindowIndex)
          }
          void refreshInspector(active, { background: true })
          void refreshSessions()
        })
        .catch((error) => {
          removePendingPaneClose(pendingClosePanesRef.current, active, paneID)
          if (removedWindowIndex !== null) {
            removePendingWindowClose(pendingCloseWindowsRef.current, active, removedWindowIndex)
          }
          const msg = error instanceof Error ? error.message : 'failed to close pane'
          setInspectorError(msg)
          pushErrorToast('Kill Pane', msg)
          void refreshInspector(active, { background: true })
          void refreshSessions()
        })
    },
    [
      activePaneOverrideRef,
      activeWindowOverrideRef,
      api,
      finalizeEndedSession,
      panes,
      pendingClosePanesRef,
      pendingCloseWindowsRef,
      pendingCreateWindowsRef,
      pendingWindowPaneFloorsRef,
      pushErrorToast,
      refreshInspector,
      refreshSessions,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
      setPanes,
      setSessions,
      setWindows,
      tabsStateRef,
      windows,
    ],
  )

  const splitPane = useCallback(
    async (direction: 'vertical' | 'horizontal') => {
      const active = tabsStateRef.current.activeSession
      if (!active) return
      const changedAt = new Date().toISOString()
      const currentWindows = windowsRef.current.filter(
        (windowInfo) => windowInfo.session === active,
      )
      const currentPanes = panesRef.current.filter((paneInfo) => paneInfo.session === active)

      const currentActiveWindowIndex =
        activeWindowOverrideRef.current ?? currentWindows.find((w) => w.active)?.index ?? null
      const currentActivePaneID =
        activePaneOverrideRef.current ?? currentPanes.find((p) => p.active)?.paneId ?? null

      const inWin =
        currentActiveWindowIndex === null
          ? []
          : currentPanes.filter((p) => p.windowIndex === currentActiveWindowIndex)
      const targetID =
        inWin.find((p) => p.paneId === currentActivePaneID)?.paneId ??
        inWin.find((p) => p.active)?.paneId ??
        inWin[0]?.paneId
      if (!targetID) {
        pushErrorToast('Split Pane', 'no pane available to split')
        return
      }
      const target = currentPanes.find((p) => p.paneId === targetID)
      if (!target) {
        pushErrorToast('Split Pane', 'target pane is not available')
        return
      }
      const expectedPaneFloor =
        (currentWindows.find((windowInfo) => windowInfo.index === target.windowIndex)?.panes ??
          inWin.length) + 1
      const pendingPaneID = buildPendingSplitPaneID(active, target.windowIndex, inWin.length)
      const operationId = createTmuxOperationId('pane-split')
      setPendingWindowPaneFloor(
        pendingWindowPaneFloorsRef.current,
        active,
        target.windowIndex,
        expectedPaneFloor,
      )
      pendingPaneSplitOpsRef.current.set(operationId, {
        operationId,
        sessionName: active,
        windowIndex: target.windowIndex,
        eventSeen: false,
        converged: false,
        timeoutId: null,
      })
      setInspectorError('')
      setSessions((prev) =>
        prev.map((item) =>
          item.name === active
            ? {
                ...item,
                panes: item.panes + 1,
                activityAt: changedAt,
              }
            : item,
        ),
      )
      setWindows((prev) =>
        prev.map((w) => ({
          ...w,
          active: w.index === target.windowIndex,
          panes: w.index === target.windowIndex ? w.panes + 1 : w.panes,
        })),
      )
      setPanes((prev) => {
        const inWindow = prev.filter((paneInfo) => paneInfo.windowIndex === target.windowIndex)
        const nextPaneIndex =
          inWindow.reduce((highest, paneInfo) => Math.max(highest, paneInfo.paneIndex), -1) + 1
        const withoutPending = prev.filter((paneInfo) => paneInfo.paneId !== pendingPaneID)
        return [
          ...withoutPending.map((p) => ({ ...p, active: false })),
          {
            session: active,
            windowIndex: target.windowIndex,
            paneIndex: nextPaneIndex,
            paneId: pendingPaneID,
            title: 'new',
            active: true,
            tty: '',
            hasUnread: false,
          },
        ]
      })
      setActiveWindowIndexOverride(target.windowIndex)
      setActivePaneIDOverride(pendingPaneID)
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/split-pane`, {
          method: 'POST',
          body: JSON.stringify({ paneId: targetID, direction, operationId }),
        })
        armPendingInspectorTimeout(pendingPaneSplitOpsRef.current, paneSplitOperation, operationId)
        settlePendingInspectorOperation(pendingPaneSplitOpsRef.current, operationId)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'failed to split pane'
        rollbackPendingInspectorOperation(
          pendingPaneSplitOpsRef.current,
          paneSplitOperation,
          operationId,
          message,
        )
      }
    },
    [
      activePaneOverrideRef,
      activeWindowOverrideRef,
      api,
      armPendingInspectorTimeout,
      panesRef,
      pendingPaneSplitOpsRef,
      pendingWindowPaneFloorsRef,
      pushErrorToast,
      rollbackPendingInspectorOperation,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
      setPanes,
      setSessions,
      settlePendingInspectorOperation,
      setWindows,
      tabsStateRef,
      windowsRef,
    ],
  )

  const handleTmuxInspectorEvent = useCallback(
    (payload: TmuxInspectorUpdatedPayload | undefined) => {
      const operationId = payload?.operationId?.trim() ?? ''
      const action = payload?.action?.trim().toLowerCase() ?? ''
      const session = payload?.session?.trim() ?? ''
      if (operationId === '') {
        return false
      }

      if (action === 'new-window') {
        const operation = pendingWindowCreateOpsRef.current.get(operationId)
        if (!operation) {
          return false
        }
        operation.eventSeen = true
        void refreshInspectorFnRef.current(session || operation.sessionName, {
          background: true,
          force: true,
        })
        void refreshSessions()
        settlePendingInspectorOperation(pendingWindowCreateOpsRef.current, operationId)
        return true
      }

      if (action === 'split-pane') {
        const operation = pendingPaneSplitOpsRef.current.get(operationId)
        if (!operation) {
          return false
        }
        operation.eventSeen = true
        void refreshInspectorFnRef.current(session || operation.sessionName, {
          background: true,
          force: true,
        })
        void refreshSessions()
        settlePendingInspectorOperation(pendingPaneSplitOpsRef.current, operationId)
        return true
      }

      return false
    },
    [
      pendingPaneSplitOpsRef,
      pendingWindowCreateOpsRef,
      refreshInspectorFnRef,
      refreshSessions,
      settlePendingInspectorOperation,
    ],
  )

  return {
    reorderWindows,
    selectWindow,
    selectPane,
    createWindow,
    closeWindow,
    splitPane,
    closePane,
    handleTmuxInspectorEvent,
  }
}
