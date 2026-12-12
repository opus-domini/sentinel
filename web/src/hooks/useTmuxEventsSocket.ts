import { useCallback, useEffect, useRef, useState } from 'react'
import { asNonNegativeInt } from './tmuxTypes'
import type {
  ActivityDeltaResponse,
  ApiFunction,
  InspectorSessionPatch,
  RuntimeMetrics,
  SeenAckMessage,
  TmuxInspectorUpdatedPayload,
  TmuxSessionsUpdatedPayload,
  TabsStateRef,
} from './tmuxTypes'
import type { SessionActivityPatch, SessionPatchApplyResult } from '@/lib/tmuxSessionEvents'
import { shouldRefreshSessionsFromEvent } from '@/lib/tmuxSessionEvents'
import { useConnectionHealth } from '@/contexts/ConnectionHealthContext'
import { useOpsEventsContext } from '@/contexts/OpsEventsContext'

type TmuxEventEnvelope = SeenAckMessage & {
  globalRev?: number
  payload?: {
    session?: string
    action?: string
    globalRev?: number
    sessionPatches?: Array<SessionActivityPatch>
    inspectorPatches?: Array<InspectorSessionPatch>
    sessions?: Array<string>
    decision?: {
      message?: string
    }
  }
}

type UseTmuxEventsSocketOptions = {
  api: ApiFunction
  authenticated: boolean
  tokenRequired: boolean
  tabsStateRef: TabsStateRef
  eventsSocketConnectedRef: React.MutableRefObject<boolean>
  runtimeMetricsRef: React.MutableRefObject<RuntimeMetrics>
  lastSessionsRefreshAtRef: React.MutableRefObject<number>
  sendPresenceOverWS: (force: boolean) => boolean
  pauseInput?: () => void
  refreshSessions: () => Promise<void>
  refreshInspector: (
    target: string,
    options?: { background?: boolean; force?: boolean },
  ) => Promise<void>
  applySessionActivityPatches: (
    rawPatches: Array<SessionActivityPatch> | undefined,
    checkOnly?: boolean,
  ) => SessionPatchApplyResult
  applyInspectorProjectionPatches: (
    rawPatches: Array<InspectorSessionPatch> | undefined,
    source?: 'activity' | 'check',
  ) => boolean
  settlePendingSeenAcks: (ok: boolean) => void
  seenAckWaitersRef: React.MutableRefObject<Map<string, (ok: boolean) => void>>
  handleTmuxSessionsEvent?: (payload: TmuxSessionsUpdatedPayload | undefined) => boolean
  handleTmuxInspectorEvent?: (payload: TmuxInspectorUpdatedPayload | undefined) => boolean
}

export function useTmuxEventsSocket(options: UseTmuxEventsSocketOptions) {
  const { ready: connectionReady } = useConnectionHealth()
  const { subscribe, forceReconnect: forceSharedReconnect } = useOpsEventsContext()
  const {
    api,
    authenticated,
    tokenRequired,
    tabsStateRef,
    eventsSocketConnectedRef,
    runtimeMetricsRef,
    lastSessionsRefreshAtRef,
    sendPresenceOverWS,
    pauseInput,
    refreshSessions,
    refreshInspector,
    applySessionActivityPatches,
    applyInspectorProjectionPatches,
    settlePendingSeenAcks,
    seenAckWaitersRef,
    handleTmuxSessionsEvent,
    handleTmuxInspectorEvent,
  } = options

  const [rawEventsSocketConnected, setRawEventsSocketConnected] = useState(false)
  const canConnect = connectionReady && (!tokenRequired || authenticated)
  const eventsSocketConnected = canConnect && rawEventsSocketConnected
  const lastGlobalRevRef = useRef(0)
  const lastEventIDRef = useRef(0)
  const lastDeltaSyncAtRef = useRef(0)
  const deltaSyncInFlightRef = useRef(false)
  const deltaPending = useRef(false)
  const deltaTimer = useRef<number | null>(null)
  const deltaGeneration = useRef(0)
  const gapPending = useRef(false)
  const sawOpen = useRef(false)
  const refreshTimerRef = useRef<{
    sessions: number | null
    inspector: number | null
  }>({ sessions: null, inspector: null })

  useEffect(() => {
    eventsSocketConnectedRef.current = eventsSocketConnected
  }, [eventsSocketConnected, eventsSocketConnectedRef])

  const syncActivityDelta = useCallback(
    async function sync(params?: { reason?: string; force?: boolean }) {
      if (tokenRequired && !authenticated) {
        return
      }
      if (deltaSyncInFlightRef.current) {
        deltaPending.current = true
        return
      }
      if (!params?.force && !eventsSocketConnectedRef.current) {
        return
      }
      const now = Date.now()
      const remaining = 900 - (now - lastDeltaSyncAtRef.current)
      if (remaining > 0) {
        if (deltaTimer.current === null)
          deltaTimer.current = window.setTimeout(() => {
            deltaTimer.current = null
            void sync({ force: true })
          }, remaining)
        return
      }
      const generation = deltaGeneration.current
      deltaPending.current = false
      deltaSyncInFlightRef.current = true
      lastDeltaSyncAtRef.current = now
      runtimeMetricsRef.current.deltaSyncCount += 1
      try {
        const since = Math.max(0, Math.trunc(lastGlobalRevRef.current))
        const data = await api<ActivityDeltaResponse>(
          `/api/tmux/activity/delta?since=${since}&limit=300`,
        )

        const responseGlobalRev =
          typeof data.globalRev === 'number' &&
          Number.isFinite(data.globalRev) &&
          data.globalRev >= 0
            ? Math.trunc(data.globalRev)
            : 0
        if (generation !== deltaGeneration.current) return
        if (responseGlobalRev < lastGlobalRevRef.current && responseGlobalRev >= since) return
        const reset = responseGlobalRev < since
        applySessionActivityPatches(data.sessionPatches)
        applyInspectorProjectionPatches(data.inspectorPatches)
        lastGlobalRevRef.current = responseGlobalRev
        // A visibility change and a socket open can request the same delta.
        // A queued read alone is never evidence of a missed event.
        gapPending.current = gapPending.current && deltaPending.current
        if (data.overflow === true || reset) {
          runtimeMetricsRef.current.deltaOverflowCount += 1
          void refreshSessions()
          const active = tabsStateRef.current.activeSession.trim()
          if (active !== '') {
            void refreshInspector(active, { background: true })
          }
        }
      } catch {
        runtimeMetricsRef.current.deltaSyncErrors += 1
      } finally {
        deltaSyncInFlightRef.current = false
        if (deltaPending.current && generation === deltaGeneration.current)
          void sync({ force: true })
      }
    },
    [
      api,
      applyInspectorProjectionPatches,
      applySessionActivityPatches,
      refreshInspector,
      refreshSessions,
      eventsSocketConnectedRef,
      runtimeMetricsRef,
      tabsStateRef,
      authenticated,
      tokenRequired,
    ],
  )

  const refreshAllState = useCallback(() => {
    if (tokenRequired && !authenticated) {
      return
    }
    void refreshSessions()
    const active = tabsStateRef.current.activeSession.trim()
    if (active !== '') {
      pauseInput?.()
      void refreshInspector(active)
    }
  }, [pauseInput, refreshInspector, refreshSessions, tabsStateRef, authenticated, tokenRequired])

  // Initial sessions sync on page load. The inspector hook owns active-session
  // details, so doing both here would duplicate /windows and /panes requests on
  // first attach.
  useEffect(() => {
    if (document.visibilityState !== 'visible') {
      return
    }
    if (tokenRequired && !authenticated) {
      return
    }
    void refreshSessions()
  }, [authenticated, refreshSessions, tokenRequired])

  // Visibility / online reconciliation
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (eventsSocketConnected) void syncActivityDelta({ reason: 'visibility-visible' })
        refreshAllState()
      }
    }
    const onOnline = () => {
      if (document.visibilityState !== 'visible') {
        return
      }
      if (eventsSocketConnected) void syncActivityDelta({ reason: 'browser-online' })
      refreshAllState()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
    }
  }, [eventsSocketConnected, refreshAllState, syncActivityDelta])

  // Adaptive fallback: poll only while WS events channel is disconnected
  useEffect(() => {
    if (tokenRequired && !authenticated) return
    if (eventsSocketConnected) return
    const runFallbackRefresh = () => {
      if (document.visibilityState !== 'visible') {
        return
      }
      runtimeMetricsRef.current.fallbackRefreshCount += 1
      refreshAllState()
    }

    const id = window.setInterval(() => {
      runFallbackRefresh()
    }, 8_000)
    return () => {
      window.clearInterval(id)
    }
  }, [eventsSocketConnected, refreshAllState, runtimeMetricsRef, authenticated, tokenRequired])

  // Expose runtime metrics on window
  useEffect(() => {
    ;(window as typeof window & { __SENTINEL_TMUX_METRICS?: unknown }).__SENTINEL_TMUX_METRICS =
      runtimeMetricsRef.current
    return () => {
      ;(window as typeof window & { __SENTINEL_TMUX_METRICS?: unknown }).__SENTINEL_TMUX_METRICS =
        undefined
    }
  }, [runtimeMetricsRef])

  // Subscribe to the single shared /ws/events connection managed by root.
  useEffect(() => {
    if (!canConnect) {
      settlePendingSeenAcks(false)
      return
    }

    type ReadKind = 'sessions' | 'inspector'
    // An unconditional notification supersedes activity hints. Re-evaluate
    // hints after the delay, since the command's own read may have landed.
    const due: Record<ReadKind, number> = { sessions: 0, inspector: 0 }
    const checks: Partial<Record<ReadKind, () => boolean>> = {}
    const schedule = (
      kind: ReadKind,
      scheduleOptions?: { minGapMs?: number; check?: () => boolean },
    ) => {
      const now = Date.now()
      const next = Math.max(
        now + 180,
        kind === 'sessions'
          ? lastSessionsRefreshAtRef.current + (scheduleOptions?.minGapMs ?? 0)
          : 0,
      )
      const timer = refreshTimerRef.current[kind]
      if (timer === null) checks[kind] = scheduleOptions?.check
      else {
        const prior = checks[kind]
        const check = scheduleOptions?.check
        checks[kind] = prior && check ? () => prior() || check() : undefined
        if (next >= due[kind]) return
        window.clearTimeout(timer)
      }
      due[kind] = next
      refreshTimerRef.current[kind] = window.setTimeout(() => {
        refreshTimerRef.current[kind] = null
        const check = checks[kind]
        delete checks[kind]
        if (check && !check()) return
        if (kind === 'sessions') void refreshSessions()
        else {
          const active = tabsStateRef.current.activeSession
          if (active.trim() !== '') void refreshInspector(active, { background: true })
        }
      }, next - now)
    }

    const scheduleActivity = (patches: Array<SessionActivityPatch> | undefined) => {
      const decision = shouldRefreshSessionsFromEvent(
        'activity',
        applySessionActivityPatches(patches),
      )
      if (decision.refresh)
        schedule('sessions', {
          minGapMs: decision.minGapMs,
          check: patches?.length
            ? () =>
                shouldRefreshSessionsFromEvent(
                  'activity',
                  applySessionActivityPatches(patches, true),
                ).refresh
            : undefined,
        })
    }
    const handleOpen = () => {
      lastEventIDRef.current = 0
      if (sawOpen.current) refreshAllState()
      sawOpen.current = true
      runtimeMetricsRef.current.wsOpenCount += 1
      setRawEventsSocketConnected(true)
      sendPresenceOverWS(true)
      if (document.visibilityState === 'visible') {
        void syncActivityDelta({ reason: 'events-open', force: true })
      }
    }

    const handleClose = () => {
      runtimeMetricsRef.current.wsCloseCount += 1
      settlePendingSeenAcks(false)
      setRawEventsSocketConnected(false)
    }

    const handleReconnectScheduled = () => {
      runtimeMetricsRef.current.wsReconnects += 1
    }

    const handleMessage = (rawMessage: unknown) => {
      runtimeMetricsRef.current.wsMessages += 1
      if (typeof rawMessage !== 'object' || rawMessage === null) return
      const msg = rawMessage as TmuxEventEnvelope

      const messageEventID = asNonNegativeInt(msg.eventId, 0)
      const previousEventID = lastEventIDRef.current
      if (messageEventID > 0 && messageEventID <= previousEventID) {
        return
      }
      if (messageEventID > lastEventIDRef.current) {
        lastEventIDRef.current = messageEventID
      }
      const hasEventGap = previousEventID > 0 && messageEventID > previousEventID + 1

      const messageGlobalRev = Math.max(
        asNonNegativeInt(msg.globalRev, 0),
        asNonNegativeInt(msg.payload?.globalRev, 0),
      )
      if (hasEventGap) {
        gapPending.current = true
        pauseInput?.()
        schedule('sessions')
        if (tabsStateRef.current.activeSession) schedule('inspector')
      }
      // Continue catching up without invalidating a newly confirmed target
      // on each activity notification or seen acknowledgement.
      if (hasEventGap || (gapPending.current && messageGlobalRev > lastGlobalRevRef.current)) {
        void syncActivityDelta({ reason: 'event-gap', force: true })
      }
      if (
        !gapPending.current &&
        messageGlobalRev > lastGlobalRevRef.current &&
        (msg.type === 'tmux.activity.updated' ||
          msg.type === 'tmux.sessions.updated' ||
          msg.type === 'tmux.seen.ack')
      ) {
        lastGlobalRevRef.current = messageGlobalRev
      }

      if (msg.type === 'tmux.seen.ack') {
        applySessionActivityPatches(msg.sessionPatches)
        applyInspectorProjectionPatches(msg.inspectorPatches)
        const requestId = (msg.requestId ?? '').trim()
        if (requestId !== '') {
          const settle = seenAckWaitersRef.current.get(requestId)
          if (settle) {
            seenAckWaitersRef.current.delete(requestId)
            settle(true)
          }
        }
        return
      }

      switch (msg.type) {
        case 'tmux.activity.updated': {
          const inspectorPatches = msg.payload?.inspectorPatches
          if (applyInspectorProjectionPatches(inspectorPatches, 'activity'))
            schedule('inspector', {
              check: () => applyInspectorProjectionPatches(inspectorPatches, 'check'),
            })
          scheduleActivity(msg.payload?.sessionPatches)
          break
        }
        case 'tmux.sessions.updated': {
          if (msg.payload?.action === 'ambiguous') {
            pauseInput?.()
            schedule('inspector')
          }
          if (msg.payload?.action === 'activity') {
            scheduleActivity(msg.payload.sessionPatches)
            break
          }
          applyInspectorProjectionPatches(msg.payload?.inspectorPatches)
          const handledTmuxSessionsEvent = handleTmuxSessionsEvent?.(msg.payload) === true
          const decision = shouldRefreshSessionsFromEvent(
            msg.payload?.action,
            applySessionActivityPatches(msg.payload?.sessionPatches),
          )
          if (!handledTmuxSessionsEvent && decision.refresh && msg.payload?.action !== 'seen') {
            if (typeof decision.minGapMs === 'number') {
              schedule('sessions', { minGapMs: decision.minGapMs })
            } else {
              schedule('sessions')
            }
          }
          break
        }
        case 'tmux.inspector.updated': {
          const action = (msg.payload?.action ?? '').trim().toLowerCase()
          if (action === '') {
            break
          }
          const handledTmuxInspectorEvent = handleTmuxInspectorEvent?.(msg.payload) === true
          const target = msg.payload?.session?.trim() ?? ''
          const active = tabsStateRef.current.activeSession
          const skipInspectorRefresh = action === 'seen' || action === 'active-window-changed'
          if (
            !handledTmuxInspectorEvent &&
            !skipInspectorRefresh &&
            target !== '' &&
            target === active
          ) {
            if (action !== 'rename-window' && action !== 'rename-pane') pauseInput?.()
            schedule('inspector')
          }
          break
        }
        default:
          break
      }
    }

    const refreshTimers = refreshTimerRef.current
    const subscription = deltaGeneration.current
    const unsubscribe = subscribe(handleMessage, {
      onOpen: handleOpen,
      onClose: handleClose,
      onReconnectScheduled: handleReconnectScheduled,
    })

    return () => {
      unsubscribe()
      deltaGeneration.current = subscription + 1
      deltaPending.current = false
      if (deltaTimer.current !== null) window.clearTimeout(deltaTimer.current)
      deltaTimer.current = null
      settlePendingSeenAcks(false)
      setRawEventsSocketConnected(false)
      for (const key of ['sessions', 'inspector'] as const) {
        const id = refreshTimers[key]
        if (id !== null) {
          window.clearTimeout(id)
          refreshTimers[key] = null
        }
      }
    }
  }, [
    applyInspectorProjectionPatches,
    applySessionActivityPatches,
    canConnect,
    handleTmuxInspectorEvent,
    handleTmuxSessionsEvent,
    refreshAllState,
    lastSessionsRefreshAtRef,
    pauseInput,
    refreshInspector,
    refreshSessions,
    runtimeMetricsRef,
    seenAckWaitersRef,
    sendPresenceOverWS,
    settlePendingSeenAcks,
    subscribe,
    syncActivityDelta,
    tabsStateRef,
  ])

  const forceReconnect = useCallback(() => {
    forceSharedReconnect()
  }, [forceSharedReconnect])

  return {
    eventsSocketConnected,
    syncActivityDelta,
    forceReconnect,
  }
}
