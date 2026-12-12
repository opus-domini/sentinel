import { useCallback, useRef } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { ConnectionState, PaneInfo, Session, SessionsResponse, WindowInfo } from '@/types'
import type {
  ApiFunction,
  DispatchTabs,
  TabsStateRef,
  TmuxInspectorUpdatedPayload,
} from './tmuxTypes'
import { tmuxInspectorQueryKey } from '@/lib/tmuxQueryCache'
import { moveSidebarItem } from '@/lib/sessionSidebarOrder'
import { createTmuxOperationId, isLocalTmuxOperation } from '@/lib/tmuxOperationId'
import { deriveTmuxCloseTransition } from '@/lib/tmuxCloseTransition'
import {
  addPendingWindowCreate,
  buildPendingSplitPaneID,
  isPendingSplitPaneID,
  setPendingWindowPaneFloor,
} from '@/lib/tmuxInspectorOptimistic'

// Window creation and pane splitting run the same optimistic protocol: record
// a provisional target, wait for the HTTP response and confirm through live
// reads. A correlated event supplies an optional ID hint.
export type PendingInspectorOperation = {
  owner: object
  operationId: string
  sessionName: string
  windowIndex: number
  createdId?: string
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
  owner: object
  isCurrent: (target: string) => boolean
  api: ApiFunction
  queryClient: QueryClient
  tabsStateRef: TabsStateRef
  sessionsRef: React.MutableRefObject<Array<Session>>
  panes: Array<PaneInfo>
  windowsRef: React.MutableRefObject<Array<WindowInfo>>
  panesRef: React.MutableRefObject<Array<PaneInfo>>
  commandSessions: React.MutableRefObject<Map<string, string>>
  restoreConfirmed: (session: string) => void
  beginCommand: (session: string, operationId: string, replaceSelection?: boolean) => boolean
  activeWindowOverrideRef: React.MutableRefObject<number | null>
  activePaneOverrideRef: React.MutableRefObject<string | null>
  pendingCreateWindowsRef: React.MutableRefObject<Map<string, Set<number>>>
  pendingWindowPaneFloorsRef: React.MutableRefObject<Map<string, Map<number, number>>>
  pendingWindowCreateOpsRef: React.MutableRefObject<Map<string, PendingInspectorOperation>>
  pendingPaneSplitOpsRef: React.MutableRefObject<Map<string, PendingInspectorOperation>>
  refreshInspectorFnRef: React.MutableRefObject<
    (target: string, params?: { background?: boolean; force?: boolean }) => Promise<void>
  >
  setSessions: React.Dispatch<React.SetStateAction<Array<Session>>>
  setWindows: React.Dispatch<React.SetStateAction<Array<WindowInfo>>>
  setPanes: React.Dispatch<React.SetStateAction<Array<PaneInfo>>>
  setInspectorError: React.Dispatch<React.SetStateAction<string>>
  setActiveWindowIndexOverride: React.Dispatch<React.SetStateAction<number | null>>
  setActivePaneIDOverride: React.Dispatch<React.SetStateAction<string | null>>
  refreshInspector: (
    target: string,
    params?: { background?: boolean; force?: boolean },
  ) => Promise<void>
  refreshSessions: (onLive?: (data: SessionsResponse) => void) => Promise<void>
  clearPendingInspectorSessionState: (session: string) => void
  armPendingInspectorTimeout: (
    operations: Map<string, PendingInspectorOperation>,
    descriptor: InspectorOperationDescriptor,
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
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          windowIds: nextOrder,
          sessionIdentity: orderedWindows[0].sessionIdentity,
        }),
      })
        .then(() => {
          void refreshInspector(active, { background: true })
        })
        .catch((error) => {
          const msg = error instanceof Error ? error.message : 'failed to reorder windows'
          if (isCurrent(active)) setInspectorError(msg)
          pushErrorToast('Reorder Windows', msg)
          void refreshInspector(active, { background: true })
        })
    },
    [isCurrent, api, pushErrorToast, refreshInspector, setInspectorError, tabsStateRef, windowsRef],
  )

  // A fresh read starts only after the last command in a burst. Never
  // replay user input or retry the mutation when its response is missing.
  const finishCommand = useCallback(
    async (session: string, operationId: string) => {
      if (commandSessions.current.get(session) !== operationId) return
      commandSessions.current.delete(session)
      return refreshInspectorFnRef.current(session, { background: true, force: true })
    },
    [commandSessions, refreshInspectorFnRef],
  )

  type Selection = { target: WindowInfo; paneID?: string }
  type Queue = { latest: Selection | null; id: string; confirming: boolean }
  const selections = useRef(new Map<string, Queue>())
  const select = useCallback(
    async (target: WindowInfo, paneID?: string) => {
      const { session, sessionIdentity, tmuxWindowId, index } = target
      if (
        !isCurrent(session) ||
        !sessionIdentity ||
        !tmuxWindowId ||
        (paneID && isPendingSplitPaneID(paneID))
      )
        return
      const previous = selections.current.get(sessionIdentity)
      const queued = previous && commandSessions.current.get(session) === previous.id
      const id = createTmuxOperationId('selection')
      if (!queued && !beginCommand(session, id, previous?.confirming)) return
      setInspectorError('')
      setActiveWindowIndexOverride(index)
      const inWindow = panes.filter((p) => p.windowIndex === index)
      setActivePaneIDOverride(
        paneID ?? inWindow.find((p) => p.active)?.paneId ?? inWindow.at(0)?.paneId ?? null,
      )
      const intent = { target, paneID }
      if (queued) {
        previous.latest = intent
        return
      }
      const queue: Queue = { latest: intent, id, confirming: false }
      selections.current.set(sessionIdentity, queue)
      try {
        while (queue.latest && commandSessions.current.get(session) === id) {
          const next: Selection = queue.latest
          queue.latest = null
          const isPane = !!next.paneID
          const action = isPane ? 'select-pane' : 'select-window'
          const operationId = createTmuxOperationId(action)
          const body = isPane
            ? {
                paneId: next.paneID,
                operationId,
                tmuxWindowId: next.target.tmuxWindowId,
                sessionIdentity,
              }
            : { tmuxWindowId: next.target.tmuxWindowId, sessionIdentity, operationId }
          try {
            await api<void>(`/api/tmux/sessions/${encodeURIComponent(session)}/${action}`, {
              method: 'POST',
              signal: AbortSignal.timeout(10_000),
              body: JSON.stringify(body),
            })
          } catch (error) {
            if (queue.latest || !isCurrent(session) || commandSessions.current.get(session) !== id)
              continue
            const msg = error instanceof Error ? error.message : 'Failed to switch target'
            setInspectorError(msg)
            pushErrorToast(isPane ? 'Switch Pane' : 'Switch Window', msg)
            setActiveWindowIndexOverride(null)
            setActivePaneIDOverride(null)
          }
        }
      } finally {
        queue.confirming = true
        await finishCommand(session, id)
        if (selections.current.get(sessionIdentity) === queue)
          selections.current.delete(sessionIdentity)
      }
    },
    [
      api,
      beginCommand,
      finishCommand,
      isCurrent,
      commandSessions,
      panes,
      pushErrorToast,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
    ],
  )
  const selectWindow = useCallback(
    (target: WindowInfo) => {
      void select(target)
    },
    [select],
  )
  const selectPane = useCallback(
    (paneID: string) => {
      const pane = panesRef.current.find((p) => p.paneId === paneID)
      const target = windowsRef.current.find((w) => w.index === pane?.windowIndex)
      if (target) void select(target, paneID)
    },
    [panesRef, select, windowsRef],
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
    if (!beginCommand(active, operationId)) return

    addPendingWindowCreate(pendingCreateWindowsRef.current, active, nextIdx)
    setPendingWindowPaneFloor(pendingWindowPaneFloorsRef.current, active, nextIdx, 1)
    pendingWindowCreateOpsRef.current.set(operationId, {
      operationId,
      sessionName: active,
      owner,
      windowIndex: nextIdx,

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
      ...prev.filter((paneInfo) => paneInfo.paneId !== pendingPaneID),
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
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({ operationId, sessionIdentity: currentWindows[0]?.sessionIdentity }),
      })
      armPendingInspectorTimeout(
        pendingWindowCreateOpsRef.current,
        windowCreateOperation,
        operationId,
      )
      void refreshSessions()
      await finishCommand(active, operationId)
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
    owner,
    armPendingInspectorTimeout,
    pendingCreateWindowsRef,
    pendingWindowCreateOpsRef,
    pendingWindowPaneFloorsRef,
    rollbackPendingInspectorOperation,
    setActivePaneIDOverride,
    setActiveWindowIndexOverride,
    setInspectorError,
    setPanes,
    setSessions,
    beginCommand,
    finishCommand,
    refreshSessions,
    setWindows,
    tabsStateRef,
    windowsRef,
  ])

  const finalizeEndedSession = useCallback(
    (session: string, reason: string) => {
      clearPendingInspectorSessionState(session)
      queryClient.removeQueries({ queryKey: tmuxInspectorQueryKey(session), exact: true })
      setSessions((prev) => prev.filter((item) => item.name !== session))
      if (isCurrent(session)) {
        setWindows([])
        setPanes([])
        setActiveWindowIndexOverride(null)
        setActivePaneIDOverride(null)
      }
      // Reached after an await, so the session that ended may no longer be the
      // active one — name it explicitly instead of tearing down whatever is.
      closeCurrentSocket(reason, session)
      resetTerminal(session)
      dispatchTabs({ type: 'close', session })
      setConnection('disconnected', reason, session)
    },
    [
      isCurrent,
      clearPendingInspectorSessionState,
      closeCurrentSocket,
      dispatchTabs,
      queryClient,
      resetTerminal,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setConnection,
      setPanes,
      setSessions,
      setWindows,
    ],
  )

  const closing = useRef(new Set<string>())
  const closeTarget = useCallback(
    async (windowInfo: WindowInfo, paneID?: string) => {
      const { session, sessionIdentity, tmuxWindowId, index } = windowInfo
      if (
        !isCurrent(session) ||
        !sessionIdentity ||
        !tmuxWindowId ||
        (paneID && isPendingSplitPaneID(paneID))
      )
        return
      const key = `${sessionIdentity}:${paneID ?? tmuxWindowId}`
      if (closing.current.has(key)) return
      const transition = deriveTmuxCloseTransition(
        windowsRef.current,
        panesRef.current,
        activeWindowOverrideRef.current,
        activePaneOverrideRef.current,
        paneID ? { type: 'pane', paneID } : { type: 'window', windowIndex: index },
      )
      if (!transition.removed) return
      const action = paneID ? 'kill-pane' : 'kill-window'
      const operationId = createTmuxOperationId(action)
      if (!beginCommand(session, operationId)) return
      closing.current.add(key)
      const user = sessionsRef.current.find((s) => s.name === session)?.user ?? ''
      setInspectorError('')
      if (!transition.sessionEnded) {
        setWindows(transition.windows)
        setPanes(transition.panes)
        setActiveWindowIndexOverride(transition.activeWindowIndex)
        setActivePaneIDOverride(transition.activePaneID)
      }
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(session)}/${action}`, {
          method: 'POST',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            paneId: paneID,
            tmuxWindowId,
            sessionIdentity,
            operationId,
          }),
        })
        if (commandSessions.current.get(session) !== operationId) return
        queryClient.removeQueries({ queryKey: tmuxInspectorQueryKey(session), exact: true })
        let confirmed = false
        let surviving = false
        await refreshSessions((data) => {
          if (commandSessions.current.get(session) !== operationId) return
          const live = data.sessions.find((s) => s.name === session)
          if (live?.degraded || data.unavailableUsers?.includes(user)) return
          confirmed = true
          if (live) {
            surviving = live.sessionIdentity === sessionIdentity
          } else {
            finalizeEndedSession(session, paneID ? 'last pane closed' : 'last window closed')
          }
        })
        if (
          !confirmed &&
          isCurrent(session) &&
          commandSessions.current.get(session) === operationId
        )
          setInspectorError('Session status unknown. Refresh to retry.')
        if (surviving) await finishCommand(session, operationId)
      } catch (error) {
        if (commandSessions.current.get(session) !== operationId) return
        restoreConfirmed(session)
        const message = error instanceof Error ? error.message : 'Close failed'
        if (isCurrent(session)) setInspectorError(message)
        pushErrorToast(paneID ? 'Kill Pane' : 'Kill Window', message)
        void refreshSessions()
        void finishCommand(session, operationId)
      } finally {
        if (commandSessions.current.get(session) === operationId)
          commandSessions.current.delete(session)
        closing.current.delete(key)
      }
    },
    [
      activePaneOverrideRef,
      activeWindowOverrideRef,
      api,
      finalizeEndedSession,
      queryClient,
      restoreConfirmed,
      beginCommand,
      finishCommand,
      commandSessions,
      isCurrent,
      panesRef,
      pushErrorToast,
      refreshSessions,
      sessionsRef,
      setActivePaneIDOverride,
      setActiveWindowIndexOverride,
      setInspectorError,
      setPanes,
      setWindows,
      windowsRef,
    ],
  )
  const closeWindow = useCallback(
    (w: WindowInfo) => {
      void closeTarget(w)
    },
    [closeTarget],
  )
  const closePane = useCallback(
    (id: string) => {
      const pane = panesRef.current.find((p) => p.paneId === id)
      const parent = windowsRef.current.find((w) => w.index === pane?.windowIndex)
      if (parent) void closeTarget(parent, id)
    },
    [closeTarget, panesRef, windowsRef],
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
      if (isPendingSplitPaneID(targetID) || !beginCommand(active, operationId)) return
      setPendingWindowPaneFloor(
        pendingWindowPaneFloorsRef.current,
        active,
        target.windowIndex,
        expectedPaneFloor,
      )
      pendingPaneSplitOpsRef.current.set(operationId, {
        operationId,
        sessionName: active,
        owner,
        windowIndex: target.windowIndex,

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
          ...withoutPending.map((p) =>
            p.windowIndex === target.windowIndex ? { ...p, active: false } : p,
          ),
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
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            paneId: targetID,
            tmuxWindowId: target.tmuxWindowId,
            sessionIdentity: target.sessionIdentity,
            direction,
            operationId,
          }),
        })
        armPendingInspectorTimeout(pendingPaneSplitOpsRef.current, paneSplitOperation, operationId)
        void refreshSessions()
        await finishCommand(active, operationId)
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
      owner,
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
      beginCommand,
      finishCommand,
      refreshSessions,
      setWindows,
      tabsStateRef,
      windowsRef,
    ],
  )

  const handleTmuxInspectorEvent = useCallback(
    (payload: TmuxInspectorUpdatedPayload | undefined) => {
      const id = payload?.operationId
      if (!id || !isLocalTmuxOperation(id)) return false
      const op = pendingWindowCreateOpsRef.current.get(id) ?? pendingPaneSplitOpsRef.current.get(id)
      if (op && payload?.session === op.sessionName) {
        op.createdId = payload.createdId ?? payload.paneId
      }
      return true
    },
    [pendingWindowCreateOpsRef, pendingPaneSplitOpsRef],
  )

  return {
    finishCommand,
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
