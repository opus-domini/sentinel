import { useCallback, useRef, useState } from 'react'
import { isTmuxBinaryMissingMessage } from './tmuxTypes'
import type { ConnectionState, Session, SessionsResponse } from '@/types'
import type {
  ApiFunction,
  DispatchTabs,
  RuntimeMetrics,
  TmuxSessionsUpdatedPayload,
  TabsStateRef,
} from './tmuxTypes'
import { slugifyTmuxName } from '@/lib/tmuxName'
import { createTmuxOperationId, isLocalTmuxOperation } from '@/lib/tmuxOperationId'
import {
  mergePendingCreateSessions,
  upsertOptimisticAttachedSession,
} from '@/lib/tmuxSessionCreate'

type UseSessionCRUDOptions = {
  api: ApiFunction
  tabsStateRef: TabsStateRef
  sessionsRef: React.MutableRefObject<Array<Session>>
  runtimeMetricsRef: React.MutableRefObject<RuntimeMetrics>
  dispatchTabs: DispatchTabs
  setSessions: React.Dispatch<React.SetStateAction<Array<Session>>>
  setTmuxUnavailable: (unavailable: boolean) => void
  closeCurrentSocket: (reason: string) => void
  resetTerminal: () => void
  setConnection: (state: ConnectionState, detail: string) => void
  refreshInspector: (
    target: string,
    options?: { background?: boolean; force?: boolean },
  ) => Promise<void>
  clearPendingInspectorSessionState: (session: string) => void
  pushErrorToast: (title: string, message: string) => void
  pushSuccessToast: (title: string, message: string) => void
  pendingCreateSessionsRef: React.MutableRefObject<Map<string, string>>
  refreshSessionPresets: () => Promise<void> | void
}

export function useSessionCRUD(options: UseSessionCRUDOptions) {
  const {
    api,
    tabsStateRef,
    sessionsRef,
    runtimeMetricsRef,
    dispatchTabs,
    setSessions,
    setTmuxUnavailable,
    closeCurrentSocket,
    resetTerminal,
    setConnection,
    refreshInspector,
    clearPendingInspectorSessionState,
    pushErrorToast,
    pushSuccessToast,
    pendingCreateSessionsRef,
    refreshSessionPresets,
  } = options

  const refreshGenerationRef = useRef(0)
  const openSequence = useRef(0)
  const lastSessionsRefreshAtRef = useRef(0)

  const [renameDialogOpen, setRenameDialogOpen] = useState(false)
  const [renameSessionTarget, setRenameSessionTarget] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [sessionsLoaded, setSessionsLoaded] = useState(false)

  const beginOpen = useCallback(() => {
    const seq = ++openSequence.current
    const epoch = tabsStateRef.current.activeEpoch
    return () => openSequence.current === seq && tabsStateRef.current.activeEpoch === epoch
  }, [tabsStateRef])

  const readSessions = useCallback(
    async (onLive?: (data: SessionsResponse) => void) => {
      runtimeMetricsRef.current.sessionsRefreshCount += 1
      const gen = ++refreshGenerationRef.current
      try {
        const data = await api<SessionsResponse>('/api/tmux/sessions', {
          signal: AbortSignal.timeout(10_000),
        })
        if (gen !== refreshGenerationRef.current) return
        setTmuxUnavailable(false)
        setSessionsLoaded(true)
        const incoming = data.sessions.map((item) =>
          data.readStartedUs ? { ...item, readStartedUs: data.readStartedUs } : item,
        )
        const renamed = new Set<string>()
        for (const old of sessionsRef.current) {
          const live = incoming.find((item) => item.name === old.name)
          if (old.sessionIdentity && live?.sessionIdentity !== old.sessionIdentity) {
            const moved = incoming.find(
              (item) => item.sessionIdentity === old.sessionIdentity && !item.degraded,
            )
            if (moved) {
              renamed.add(old.name)
              clearPendingInspectorSessionState(old.name)
              dispatchTabs({ type: 'rename', oldName: old.name, newName: moved.name })
              continue
            }
          }
          if (data.unavailableUsers?.includes(old.user ?? '') && !live) {
            incoming.push({ ...old, degraded: true })
            if (!old.degraded) clearPendingInspectorSessionState(old.name)
          } else if (live?.degraded) {
            if (!old.degraded) clearPendingInspectorSessionState(old.name)
          } else if (
            (old.degraded && live?.sessionIdentity) ||
            (old.sessionIdentity &&
              live?.sessionIdentity &&
              old.sessionIdentity !== live.sessionIdentity)
          ) {
            clearPendingInspectorSessionState(old.name)
            if (tabsStateRef.current.activeSession === old.name) {
              closeCurrentSocket('session replaced')
              resetTerminal()
              dispatchTabs({ type: 'activate', session: old.name })
              void refreshInspector(old.name, { force: true })
            }
          }
        }
        onLive?.(data)
        const merged = mergePendingCreateSessions(incoming, pendingCreateSessionsRef.current)
        // Pending creates are cleared only after the sessions endpoint
        // confirms them. This keeps optimistic sidebar entries visible while
        // tmux/watchtower convergence is still catching up after creation.
        for (const name of merged.confirmedPendingNames) {
          pendingCreateSessionsRef.current.delete(name)
        }
        const currentActiveSession = tabsStateRef.current.activeSession.trim()
        const sessionNames = merged.sessionNamesForSync
        setSessions(merged.sessions)
        for (const { name } of sessionsRef.current) {
          if (sessionNames.includes(name)) continue
          clearPendingInspectorSessionState(name)
        }
        if (
          currentActiveSession !== '' &&
          !renamed.has(currentActiveSession) &&
          !sessionNames.includes(currentActiveSession)
        ) {
          closeCurrentSocket('active session removed')
          resetTerminal()
          setConnection('disconnected', 'active session removed')
        }
        dispatchTabs({ type: 'sync', sessions: sessionNames })
      } catch (error) {
        if (gen !== refreshGenerationRef.current) return
        const message = error instanceof Error ? error.message : 'failed to refresh sessions'
        const unavailable = isTmuxBinaryMissingMessage(message)
        setTmuxUnavailable(unavailable)
        pushErrorToast('Refresh Sessions', message)
      } finally {
        if (gen === refreshGenerationRef.current) {
          lastSessionsRefreshAtRef.current = Date.now()
        }
      }
    },
    [
      api,
      clearPendingInspectorSessionState,
      refreshInspector,
      closeCurrentSocket,
      dispatchTabs,
      pendingCreateSessionsRef,
      resetTerminal,
      runtimeMetricsRef,
      pushErrorToast,
      sessionsRef,
      setConnection,
      setSessions,
      setTmuxUnavailable,
      tabsStateRef,
    ],
  )
  const sessionRead = useRef<Promise<void> | null>(null)
  const trailingRead = useRef(false)
  const confirmations = useRef<Array<(data: SessionsResponse) => void>>([])
  const refreshSessions = useCallback(
    (onLive?: (data: SessionsResponse) => void) => {
      if (onLive) confirmations.current.push(onLive)
      if (sessionRead.current) {
        trailingRead.current = true
        refreshGenerationRef.current++
        return sessionRead.current
      }
      const drain = async () => {
        try {
          do {
            trailingRead.current = false
            await readSessions((data) => {
              for (const confirm of confirmations.current.splice(0)) confirm(data)
            })
          } while (trailingRead.current)
        } finally {
          confirmations.current = []
          sessionRead.current = null
        }
      }
      sessionRead.current = drain()
      return sessionRead.current
    },
    [readSessions],
  )

  const activateSession = useCallback(
    (session: string, icon = '') => {
      openSequence.current += 1
      if (session === tabsStateRef.current.activeSession) return
      if (sessionRead.current) {
        refreshGenerationRef.current++
        trailingRead.current = true
      }
      const optimisticAt = new Date().toISOString()
      setSessions((prev) => upsertOptimisticAttachedSession(prev, session, optimisticAt, icon))
      dispatchTabs({ type: 'activate', session })
    },
    [dispatchTabs, setSessions, tabsStateRef],
  )

  const createSession = useCallback(
    async (name: string, cwd: string, icon = '', user?: string) => {
      const seed = name.trim()
      if (!seed) throw new Error('session name required')
      const ownsFocus = beginOpen()
      const operationId = createTmuxOperationId('session-create')
      const placeholder = !sessionsRef.current.some((item) => item.name === seed)
      if (placeholder) {
        const now = new Date().toISOString()
        pendingCreateSessionsRef.current.set(seed, now)
        setSessions((prev) => upsertOptimisticAttachedSession(prev, seed, now, icon, user))
      }
      try {
        const result = await api<{ name: string }>('/api/tmux/sessions', {
          method: 'POST',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({ name: seed, cwd, icon, operationId, user: user || undefined }),
        })
        const created = result.name.trim()
        if (!created) throw new Error('Missing session name')
        pendingCreateSessionsRef.current.delete(seed)
        if (placeholder && created !== seed)
          setSessions((prev) => prev.filter((item) => item.name !== seed))
        if (ownsFocus()) activateSession(created, icon)
        pushSuccessToast('Create Session', `session "${created}" created`)
      } catch (error) {
        pendingCreateSessionsRef.current.delete(seed)
        if (placeholder) setSessions((prev) => prev.filter((item) => item.name !== seed))
        const message = error instanceof Error ? error.message : 'Failed to create session'
        pushErrorToast('Create Session', message)
        throw new Error(message)
      } finally {
        void refreshSessions()
      }
    },
    [
      activateSession,
      api,
      beginOpen,
      pendingCreateSessionsRef,
      pushErrorToast,
      pushSuccessToast,
      refreshSessions,
      sessionsRef,
      setSessions,
    ],
  )

  // The POST owns the final name. Its WS echo may arrive on either side of it.
  const handleTmuxSessionsEvent = useCallback(
    (payload: TmuxSessionsUpdatedPayload | undefined) => isLocalTmuxOperation(payload?.operationId),
    [],
  )

  const killSession = useCallback(
    async (name: string) => {
      const session = name.trim()
      if (!session) return
      const target = sessionsRef.current.find((item) => item.name === session)
      if (!target?.sessionIdentity || target.degraded) {
        pushErrorToast('Kill Session', 'Refresh the session before closing it.')
        void refreshSessions()
        return
      }
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(session)}`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            sessionIdentity: target.sessionIdentity,
            operationId: createTmuxOperationId('delete-session'),
          }),
        })
        void refreshSessionPresets()
        pushSuccessToast('Kill Session', `session "${session}" killed`)
      } catch (error) {
        pushErrorToast(
          'Kill Session',
          error instanceof Error ? error.message : 'failed to kill session',
        )
      } finally {
        await refreshSessions()
      }
    },
    [sessionsRef, pushErrorToast, api, refreshSessionPresets, pushSuccessToast, refreshSessions],
  )

  const renameIdentity = useRef<string | undefined>(undefined)
  const renameActive = useCallback(
    async (targetSession: string, newName: string) => {
      const active = targetSession.trim()
      if (!active) {
        const msg = 'no active session'
        throw new Error(msg)
      }
      const sanitized = slugifyTmuxName(newName).trim()
      if (!sanitized || sanitized === active) return
      if (sessionsRef.current.some((item) => item.name === sanitized && item.name !== active)) {
        const msg = `session "${sanitized}" already exists`
        pushErrorToast('Rename Session', msg)
        throw new Error(msg)
      }
      const target = sessionsRef.current.find((item) => item.name === active)
      try {
        if (
          !target?.sessionIdentity ||
          target.degraded ||
          target.sessionIdentity !== renameIdentity.current
        )
          throw new Error('Session changed. Open the rename dialog again.')
        await api<{ name: string }>(`/api/tmux/sessions/${encodeURIComponent(active)}`, {
          method: 'PATCH',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            newName: sanitized,
            sessionIdentity: target.sessionIdentity,
            operationId: createTmuxOperationId('rename-session'),
          }),
        })
        pushSuccessToast('Rename Session', `"${active}" -> "${sanitized}"`)
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'failed to rename session'
        pushErrorToast('Rename Session', msg)
        throw new Error(msg)
      } finally {
        await refreshSessions()
      }
    },
    [api, pushErrorToast, pushSuccessToast, refreshSessions, sessionsRef],
  )

  const setSessionIcon = useCallback(
    async (session: string, icon: string) => {
      const target = session.trim()
      if (target === '') return
      const previousIcon = sessionsRef.current.find((item) => item.name === target)?.icon ?? ''
      setSessions((prev) =>
        prev.map((item) =>
          item.name === target ? { ...item, icon, activityAt: new Date().toISOString() } : item,
        ),
      )
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(target)}/icon`, {
          method: 'PATCH',
          body: JSON.stringify({ icon }),
        })
      } catch {
        setSessions((prev) =>
          prev.map((item) => (item.name === target ? { ...item, icon: previousIcon } : item)),
        )
        pushErrorToast('Change Icon', 'failed to change session icon')
      }
    },
    [api, pushErrorToast, sessionsRef, setSessions],
  )

  const handleOpenRenameDialogForSession = useCallback(
    (session: string) => {
      const target = session.trim()
      if (!target) {
        pushErrorToast('Rename Session', 'no active session')
        return
      }
      renameIdentity.current = sessionsRef.current.find(
        (item) => item.name === target,
      )?.sessionIdentity
      setRenameSessionTarget(target)
      setRenameValue(target)
      setRenameDialogOpen(true)
    },
    [pushErrorToast, sessionsRef],
  )

  const handleSubmitRename = useCallback(async () => {
    const target = renameSessionTarget?.trim() ?? ''
    if (!target) throw new Error('no active session')
    await renameActive(target, renameValue)
    setRenameSessionTarget(null)
  }, [renameActive, renameSessionTarget, renameValue])

  const closeTab = useCallback(
    (name: string) => {
      const wasActive = tabsStateRef.current.activeSession === name
      const nextCount = tabsStateRef.current.openTabs.filter((t) => t !== name).length
      setSessions((prev) =>
        prev.map((item) =>
          item.name === name ? { ...item, attached: Math.max(0, item.attached - 1) } : item,
        ),
      )
      if (wasActive) {
        closeCurrentSocket('detached')
        resetTerminal()
      }
      dispatchTabs({ type: 'close', session: name })
      if (wasActive && nextCount === 0) setConnection('disconnected', 'detached')
    },
    [closeCurrentSocket, dispatchTabs, resetTerminal, setConnection, setSessions, tabsStateRef],
  )

  const detachSession = useCallback(
    (name: string) => {
      const isOpen = tabsStateRef.current.openTabs.includes(name)
      if (!isOpen) return
      closeTab(name)
    },
    [closeTab, tabsStateRef],
  )

  const reorderTabs = useCallback(
    (from: number, to: number) => {
      dispatchTabs({ type: 'reorder', from, to })
    },
    [dispatchTabs],
  )

  return {
    // State
    renameDialogOpen,
    renameValue,
    sessionsLoaded,
    // Refs
    lastSessionsRefreshAtRef,
    // Actions
    refreshSessions,
    beginOpen,
    activateSession,
    createSession,
    handleTmuxSessionsEvent,
    killSession,
    setSessionIcon,
    handleOpenRenameDialogForSession,
    handleSubmitRename,
    closeTab,
    detachSession,
    reorderTabs,
    setRenameDialogOpen,
    setRenameSessionTarget,
    setRenameValue,
  }
}
