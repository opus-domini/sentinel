import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefCallback } from 'react'
import type { ConnectionState } from '@/types'
import { useViewport } from '@/contexts/ViewportContext'
import { writeClipboardText } from '@/lib/clipboardProvider'
import { attachTouchWheelBridge } from '@/lib/touchWheelBridge'
import {
  EMPTY_TERMINAL_MODIFIERS,
  consumeStickyModifiers,
  isAutomaticTerminalReport,
  lockModifier as setLockedModifier,
  toggleStickyModifier,
  transformTerminalInput,
} from '@/lib/terminalInput'
import type { ModifierName, TerminalInput, TerminalModifiers } from '@/lib/terminalInput'
import { THEME_STORAGE_KEY, getTerminalTheme } from '@/lib/terminalThemes'
import { buildWSProtocols, buildWSURL } from '@/lib/wsAuth'
import { useConnectionHealth } from '@/contexts/ConnectionHealthContext'
import { useToastContext } from '@/contexts/ToastContext'
import { attachTouchTerminalSelection } from '@/lib/touchTerminalSelection'
import {
  FONT_SIZE_KEY,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  SOCKET_HANDSHAKE_TIMEOUT_MS,
  TERMINAL_INPUT_FRAME_MAX_BYTES,
  TERMINAL_WRITE_BATCH_MAX_BYTES,
  TERMINAL_WRITE_FLUSH_FALLBACK_MS,
  TERMINAL_WRITE_IN_FLIGHT_TIMEOUT_MS,
  TERMINAL_WRITE_QUEUE_MAX_BYTES,
  applyTerminalChrome,
  attachRuntimeHostDom,
  cleanupRuntimeHostResizeObserver,
  clearRuntimeHandshakeTimer,
  clearRuntimeReconnectTimer,
  clearRuntimeWriteQueue,
  createSessionRuntime,
  disposeSessionRuntimeResources,
  isSocketOpenOrConnecting,
  loadFontSize,
  refreshRuntimeRenderer,
  sendRuntimeResize,
  takeRuntimeWriteBatch,
} from './terminalRuntime'
import type { SessionRuntime, TerminalRuntimeMetrics } from './terminalRuntime'

type UseTerminalTmuxArgs = {
  inputSessionRef: React.MutableRefObject<string> & { generation?: number }
  openTabs: Array<string>
  activeSession: string
  activeEpoch: number
  sidebarCollapsed: boolean
  onAttachedMobile: () => void
  onReconnect?: (session: string) => void
  wsPath?: string
  wsQueryKey?: string
  connectingVerb?: string
  connectedVerb?: string
  allowWheelInAlternateBuffer?: boolean
  suppressBrowserContextMenu?: boolean
}

type UseTerminalTmuxResult = {
  getTerminalHostRef: (session: string) => RefCallback<HTMLDivElement>
  connectionState: ConnectionState
  statusDetail: string
  termCols: number
  termRows: number
  setConnection: (next: ConnectionState, detail: string, session?: string) => void
  closeCurrentSocket: (reason?: string, session?: string) => void
  resetTerminal: (session?: string) => void
  sendKey: (input: TerminalInput) => boolean
  modifiers: TerminalModifiers
  toggleModifier: (modifier: ModifierName) => void
  lockModifier: (modifier: ModifierName) => void
  selectionMode: boolean
  hasSelection: boolean
  enterSelectionMode: () => void
  copySelection: () => Promise<boolean>
  cancelSelection: () => void
  flushComposition: () => void
  focusTerminal: () => void
  zoomIn: () => void
  zoomOut: () => void
  reconnectActiveSession: (options?: { force?: boolean }) => void
}

export function useTerminalTmux({
  inputSessionRef,
  openTabs,
  activeSession,
  activeEpoch,
  sidebarCollapsed,
  onAttachedMobile,
  onReconnect,
  wsPath = '/ws/tmux',
  wsQueryKey = 'session',
  connectingVerb = 'opening',
  connectedVerb = 'attached',
  allowWheelInAlternateBuffer = false,
  suppressBrowserContextMenu = false,
}: UseTerminalTmuxArgs): UseTerminalTmuxResult {
  const { ready: connectionReady, issue: connectionIssue } = useConnectionHealth()
  const { pushToast } = useToastContext()
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected')
  const [statusDetail, setStatusDetail] = useState('ready')
  const [termCols, setTermCols] = useState(0)
  const [termRows, setTermRows] = useState(0)
  const [fontSize, setFontSize] = useState(loadFontSize)
  const [themeId, setThemeId] = useState(
    () => localStorage.getItem(THEME_STORAGE_KEY) ?? 'sentinel',
  )
  const [selectionMode, setSelectionMode] = useState(false)
  const [hasSelection, setHasSelection] = useState(false)
  const selectionModeRef = useRef(false)

  const { touchOptimized: isMobile } = useViewport()
  const isMobileRef = useRef(isMobile)
  useEffect(() => {
    isMobileRef.current = isMobile
  }, [isMobile])

  const isMountedRef = useRef(true)
  const [modifiers, setModifiers] = useState<TerminalModifiers>(EMPTY_TERMINAL_MODIFIERS)
  const modifiersRef = useRef<TerminalModifiers>(EMPTY_TERMINAL_MODIFIERS)
  const activeSessionRef = useRef(activeSession)
  const runtimesRef = useRef(new Map<string, SessionRuntime>())
  const hostsRef = useRef(new Map<string, HTMLDivElement>())
  const hostCallbacksRef = useRef(new Map<string, RefCallback<HTMLDivElement>>())
  const terminalMetricsRef = useRef<TerminalRuntimeMetrics>({
    renderer: 'dom',
    writeBatchCount: 0,
    writeBytes: 0,
    writeMaxQueueBytes: 0,
    writeRecoveries: 0,
    writeBacklogRecoveries: 0,
    writeStallRecoveries: 0,
  })

  const updateModifiers = useCallback(
    (update: (current: TerminalModifiers) => TerminalModifiers) => {
      const next = update(modifiersRef.current)
      modifiersRef.current = next
      if (isMountedRef.current) {
        setModifiers(next)
      }
    },
    [],
  )

  const resetModifiers = useCallback(() => {
    updateModifiers(() => EMPTY_TERMINAL_MODIFIERS)
  }, [updateModifiers])

  const toggleModifier = useCallback(
    (modifier: ModifierName) => {
      updateModifiers((current) => toggleStickyModifier(current, modifier))
    },
    [updateModifiers],
  )

  const lockModifier = useCallback(
    (modifier: ModifierName) => {
      updateModifiers((current) => setLockedModifier(current, modifier))
    },
    [updateModifiers],
  )

  const lastBlockedNotice = useRef(0)
  const allowInput = useCallback(
    (runtime: SessionRuntime, notifyOnBlock = true): boolean => {
      const socket = runtime.socket
      if (activeSessionRef.current !== runtime.session) return false
      if (
        !socket ||
        socket.readyState !== WebSocket.OPEN ||
        runtime.connectionState !== 'connected' ||
        inputSessionRef.current !== runtime.session
      ) {
        if (notifyOnBlock && Date.now() - lastBlockedNotice.current > 1200) {
          lastBlockedNotice.current = Date.now()
          pushToast({
            level: 'error',
            title: 'Input paused',
            message: 'Wait for the terminal target. This input was discarded.',
          })
        }
        return false
      }

      return true
    },
    [inputSessionRef, pushToast],
  )
  const sendRuntimeInput = useCallback(
    (runtime: SessionRuntime, input: TerminalInput, notifyOnBlock = true): boolean => {
      if (!allowInput(runtime, notifyOnBlock) || !runtime.socket) return false
      const socket = runtime.socket
      const transformed = transformTerminalInput(input, modifiersRef.current)
      if (transformed.data === '') {
        return false
      }

      try {
        const payload = runtime.encoder.encode(transformed.data)
        for (
          let offset = 0;
          offset < payload.byteLength;
          offset += TERMINAL_INPUT_FRAME_MAX_BYTES
        ) {
          socket.send(payload.subarray(offset, offset + TERMINAL_INPUT_FRAME_MAX_BYTES))
        }
      } catch {
        return false
      }

      if (transformed.consumesSticky) {
        updateModifiers(consumeStickyModifiers)
      }
      return true
    },
    [updateModifiers, allowInput],
  )

  const setRuntimeStatus = useCallback(
    (runtime: SessionRuntime, next: ConnectionState, detail: string) => {
      runtime.connectionState = next
      runtime.statusDetail = detail
      if (!isMountedRef.current || activeSessionRef.current !== runtime.session) {
        return
      }
      setConnectionState(next)
      setStatusDetail(detail)
    },
    [],
  )

  const publishActiveRuntimeState = useCallback(() => {
    if (!isMountedRef.current) {
      return
    }

    const sessionName = activeSessionRef.current.trim()
    if (sessionName === '') {
      setConnectionState('disconnected')
      setStatusDetail('no session attached')
      setTermCols(0)
      setTermRows(0)
      return
    }

    const runtime = runtimesRef.current.get(sessionName)
    if (!runtime) {
      setConnectionState('disconnected')
      setStatusDetail('disconnected')
      setTermCols(0)
      setTermRows(0)
      return
    }

    setConnectionState(runtime.connectionState)
    setStatusDetail(runtime.statusDetail)
    setTermCols(runtime.cols)
    setTermRows(runtime.rows)
  }, [])

  const fitRuntime = useCallback(
    (runtime: SessionRuntime, options?: { forceRefresh?: boolean }) => {
      if (!runtime.terminal.element) {
        return
      }
      const previousCols = runtime.cols
      const previousRows = runtime.rows
      runtime.fitAddon.fit()
      runtime.cols = runtime.terminal.cols
      runtime.rows = runtime.terminal.rows
      const sizeChanged = runtime.cols !== previousCols || runtime.rows !== previousRows
      sendRuntimeResize(runtime, runtime.cols, runtime.rows)
      if (sizeChanged || options?.forceRefresh === true) {
        refreshRuntimeRenderer(runtime)
      }

      if (!isMountedRef.current || activeSessionRef.current !== runtime.session) {
        return
      }
      setTermCols(runtime.cols)
      setTermRows(runtime.rows)
    },
    [],
  )

  const refreshActiveRuntime = useCallback(() => {
    const runtime = runtimesRef.current.get(activeSessionRef.current.trim())
    if (runtime) {
      refreshRuntimeRenderer(runtime)
    }
  }, [])

  const observeHostResize = useCallback(
    (runtime: SessionRuntime, host: HTMLDivElement) => {
      cleanupRuntimeHostResizeObserver(runtime)
      if (typeof ResizeObserver === 'undefined') {
        return
      }

      const queueFit = () => {
        if (runtime.hostResizeRafId !== null) {
          window.cancelAnimationFrame(runtime.hostResizeRafId)
        }
        runtime.hostResizeRafId = window.requestAnimationFrame(() => {
          runtime.hostResizeRafId = null
          if (
            activeSessionRef.current !== runtime.session ||
            runtimesRef.current.get(runtime.session) !== runtime
          ) {
            return
          }
          fitRuntime(runtime)
        })
      }

      const observer = new ResizeObserver(() => {
        queueFit()
      })
      observer.observe(host)
      runtime.hostResizeObserver = observer
      queueFit()
    },
    [fitRuntime],
  )

  const openRuntimeInHost = useCallback(
    (runtime: SessionRuntime, host: HTMLDivElement) => {
      applyTerminalChrome(host, themeId)
      observeHostResize(runtime, host)
      if (runtime.terminal.element) {
        runtime.terminal.element.style.backgroundColor =
          getTerminalTheme(themeId).colors.background ?? ''
        runtime.touchWheelDispose.dispose()
        runtime.touchWheelDispose = { dispose: () => undefined }
        if (isMobileRef.current && allowWheelInAlternateBuffer) {
          const screen = runtime.terminal.element.querySelector<HTMLElement>('.xterm-screen')
          runtime.touchWheelDispose = attachTouchWheelBridge({
            host,
            dispatchTarget: screen ?? runtime.terminal.element,
          })
        }
        refreshRuntimeRenderer(runtime)
        return
      }

      const openTerminal = () => {
        attachRuntimeHostDom({
          runtime,
          host,
          themeId,
          allowWheelInAlternateBuffer,
          suppressBrowserContextMenu,
          isMobile: () => isMobileRef.current,
          getModifiers: () => modifiersRef.current,
          isRuntimeActive: () => runtimesRef.current.get(runtime.session) === runtime,
          fitRuntime,
          sendRuntimeInput,
          allowInput,
          getInputGeneration: () => inputSessionRef.generation ?? 0,
        })
      }

      void document.fonts.ready.then(openTerminal).catch(() => openTerminal())
    },
    [
      allowWheelInAlternateBuffer,
      fitRuntime,
      inputSessionRef,
      observeHostResize,
      sendRuntimeInput,
      allowInput,
      suppressBrowserContextMenu,
      themeId,
    ],
  )

  const isSocketCurrent = useCallback(
    (runtime: SessionRuntime, generation: number, socket: WebSocket): boolean => {
      return (
        runtimesRef.current.get(runtime.session) === runtime &&
        runtime.generation === generation &&
        runtime.socket === socket
      )
    },
    [],
  )

  const isRuntimeCurrent = useCallback((runtime: SessionRuntime, generation: number): boolean => {
    return runtimesRef.current.get(runtime.session) === runtime && runtime.generation === generation
  }, [])

  const recoverRuntimeWritePipeline = useCallback(
    (runtime: SessionRuntime, detail: string, reason: 'backlog' | 'stall') => {
      terminalMetricsRef.current.writeRecoveries += 1
      if (reason === 'backlog') {
        terminalMetricsRef.current.writeBacklogRecoveries += 1
      } else {
        terminalMetricsRef.current.writeStallRecoveries += 1
      }
      clearRuntimeWriteQueue(runtime)
      runtime.terminal.reset()
      setRuntimeStatus(runtime, 'connecting', detail)
      if (runtime.socket && isSocketOpenOrConnecting(runtime.socket)) {
        runtime.manualCloseReason = null
        runtime.socket.close()
      }
    },
    [setRuntimeStatus],
  )

  const enqueueRuntimeWrite = useCallback(
    (runtime: SessionRuntime, generation: number, chunk: Uint8Array) => {
      if (chunk.byteLength === 0 || !isRuntimeCurrent(runtime, generation)) {
        return
      }

      runtime.writeQueue.push(chunk)
      runtime.writeQueueBytes += chunk.byteLength
      terminalMetricsRef.current.writeMaxQueueBytes = Math.max(
        terminalMetricsRef.current.writeMaxQueueBytes,
        runtime.writeQueueBytes,
      )
      if (runtime.writeQueueBytes > TERMINAL_WRITE_QUEUE_MAX_BYTES) {
        recoverRuntimeWritePipeline(runtime, 'terminal output backlog; reconnecting', 'backlog')
        return
      }
      if (
        runtime.writeFlushRafId !== null ||
        runtime.writeFlushTimeoutId !== null ||
        runtime.writeInFlightGeneration !== null
      ) {
        return
      }

      const flush = (flushToken: number) => {
        if (runtime.writeFlushToken !== flushToken || !isRuntimeCurrent(runtime, generation)) {
          return
        }
        runtime.writeFlushToken += 1
        if (runtime.writeFlushRafId !== null) {
          window.cancelAnimationFrame(runtime.writeFlushRafId)
          runtime.writeFlushRafId = null
        }
        if (runtime.writeFlushTimeoutId !== null) {
          window.clearTimeout(runtime.writeFlushTimeoutId)
          runtime.writeFlushTimeoutId = null
        }

        const payload = takeRuntimeWriteBatch(runtime, TERMINAL_WRITE_BATCH_MAX_BYTES)
        if (payload !== null) {
          runtime.writeInFlightGeneration = generation
          terminalMetricsRef.current.writeBatchCount += 1
          terminalMetricsRef.current.writeBytes += payload.byteLength
          runtime.writeInFlightTimeoutId = window.setTimeout(() => {
            if (
              runtime.writeInFlightGeneration !== generation ||
              !isRuntimeCurrent(runtime, generation)
            ) {
              return
            }
            recoverRuntimeWritePipeline(runtime, 'terminal renderer stalled; reconnecting', 'stall')
          }, TERMINAL_WRITE_IN_FLIGHT_TIMEOUT_MS)
          runtime.terminal.write(payload, () => {
            if (runtime.writeInFlightGeneration !== generation) {
              return
            }
            if (runtime.writeInFlightTimeoutId !== null) {
              window.clearTimeout(runtime.writeInFlightTimeoutId)
              runtime.writeInFlightTimeoutId = null
            }
            runtime.writeInFlightGeneration = null
            if (!isRuntimeCurrent(runtime, generation)) {
              return
            }
            if (runtime.writeQueue.length > 0) {
              scheduleFlush()
            }
          })
        }
      }

      const scheduleFlush = () => {
        const flushToken = runtime.writeFlushToken + 1
        runtime.writeFlushToken = flushToken
        runtime.writeFlushRafId = window.requestAnimationFrame(() => {
          flush(flushToken)
        })
        runtime.writeFlushTimeoutId = window.setTimeout(() => {
          flush(flushToken)
        }, TERMINAL_WRITE_FLUSH_FALLBACK_MS)
      }

      scheduleFlush()
    },
    [isRuntimeCurrent, recoverRuntimeWritePipeline],
  )

  const connectRuntime = useCallback(
    function connectRuntime(
      runtime: SessionRuntime,
      options?: { resetTerminal?: boolean; force?: boolean },
    ) {
      if (activeSessionRef.current !== runtime.session) return
      if (!connectionReady) {
        setRuntimeStatus(
          runtime,
          connectionIssue ? 'error' : 'disconnected',
          connectionIssue?.message ?? 'checking server connection',
        )
        return
      }
      if (!options?.force && isSocketOpenOrConnecting(runtime.socket)) {
        return
      }

      clearRuntimeReconnectTimer(runtime)
      clearRuntimeHandshakeTimer(runtime)
      runtime.generation += 1
      const generation = runtime.generation
      clearRuntimeWriteQueue(runtime)

      const previousSocket = runtime.socket
      if (previousSocket) {
        if (!runtime.manualCloseReason) {
          runtime.manualCloseReason = 'reconnecting'
        }
        runtime.socket = null
        previousSocket.close()
      }

      if (options?.resetTerminal !== false) {
        runtime.terminal.reset()
      }
      setRuntimeStatus(runtime, 'connecting', `${connectingVerb} ${runtime.session}`)

      const params = new URLSearchParams({ [wsQueryKey]: runtime.session })
      if (runtime.cols > 0 && runtime.rows > 0) {
        params.set('cols', String(runtime.cols))
        params.set('rows', String(runtime.rows))
      }
      const socket = new WebSocket(buildWSURL(wsPath, params), buildWSProtocols())
      socket.binaryType = 'arraybuffer'
      runtime.socket = socket
      runtime.lastSentCols = 0
      runtime.lastSentRows = 0
      runtime.handshakeTimer = window.setTimeout(() => {
        runtime.handshakeTimer = null
        if (!isSocketCurrent(runtime, generation, socket)) {
          return
        }

        socket.close()
      }, SOCKET_HANDSHAKE_TIMEOUT_MS)

      runtime.manualCloseReason = null
      socket.onopen = () => {
        if (isSocketCurrent(runtime, generation, socket)) fitRuntime(runtime)
      }

      socket.onmessage = (event) => {
        if (!isSocketCurrent(runtime, generation, socket)) {
          return
        }

        if (typeof event.data === 'string') {
          try {
            const message = JSON.parse(event.data) as {
              type?: string
              message?: string
              state?: string
              session?: string
            }
            if (
              message.type === 'status' &&
              message.state === 'attached' &&
              message.session === runtime.session &&
              activeSessionRef.current === runtime.session
            ) {
              clearRuntimeHandshakeTimer(runtime)
              runtime.reconnect.reset()
              setRuntimeStatus(runtime, 'connected', `${connectedVerb} ${runtime.session}`)
              if (isMobileRef.current) onAttachedMobile()
              else if (document.activeElement === document.body) runtime.terminal.focus()
            }
            if (message.type === 'error') {
              setRuntimeStatus(runtime, 'error', message.message ?? 'terminal error')
            }
          } catch {
            // ignore invalid control frame
          }
          return
        }

        if (event.data instanceof ArrayBuffer) {
          enqueueRuntimeWrite(runtime, generation, new Uint8Array(event.data))
          return
        }

        if (event.data instanceof Blob) {
          void event.data.arrayBuffer().then((buffer) => {
            if (!isSocketCurrent(runtime, generation, socket)) {
              return
            }
            enqueueRuntimeWrite(runtime, generation, new Uint8Array(buffer))
          })
        }
      }

      socket.onerror = () => {
        if (!isSocketCurrent(runtime, generation, socket)) {
          return
        }
        setRuntimeStatus(runtime, 'error', 'websocket error')
      }

      socket.onclose = () => {
        if (!isRuntimeCurrent(runtime, generation)) return
        clearRuntimeHandshakeTimer(runtime)
        if (runtime.socket === socket) {
          runtime.socket = null
        }
        if (activeSessionRef.current === runtime.session) {
          resetModifiers()
        }
        const wasManual = runtime.manualCloseReason !== null
        const reason = runtime.manualCloseReason ?? 'connection closed'
        runtime.manualCloseReason = null

        if (wasManual || activeSessionRef.current !== runtime.session) {
          setRuntimeStatus(runtime, 'disconnected', reason)
          return
        }

        // Unexpected close — schedule auto-reconnect with backoff
        const delay = runtime.reconnect.next()
        const delaySec = Math.ceil(delay / 1000)
        setRuntimeStatus(runtime, 'connecting', `reconnecting in ${delaySec}s`)
        runtime.reconnectTimer = window.setTimeout(() => {
          runtime.reconnectTimer = null
          if (
            activeSessionRef.current === runtime.session &&
            isRuntimeCurrent(runtime, generation)
          ) {
            onReconnect?.(runtime.session)
            connectRuntime(runtime, { resetTerminal: false })
          }
        }, delay)
      }
    },
    [
      connectionIssue,
      connectionReady,
      connectedVerb,
      connectingVerb,
      enqueueRuntimeWrite,
      fitRuntime,
      isRuntimeCurrent,
      isSocketCurrent,
      onAttachedMobile,
      onReconnect,
      resetModifiers,
      setRuntimeStatus,
      wsPath,
      wsQueryKey,
    ],
  )

  const closeRuntimeSocket = useCallback(
    (runtime: SessionRuntime, reason?: string) => {
      clearRuntimeReconnectTimer(runtime)
      clearRuntimeHandshakeTimer(runtime)

      if (reason && reason !== '') {
        runtime.manualCloseReason = reason
      }

      const socket = runtime.socket
      if (!socket) {
        if (reason && reason !== '') {
          setRuntimeStatus(runtime, 'disconnected', reason)
        }
        return
      }

      runtime.socket = null
      socket.close()
    },
    [setRuntimeStatus],
  )

  const createRuntime = useCallback(
    (session: string): SessionRuntime => {
      const runtime = createSessionRuntime({
        session,
        fontSize,
        themeId,
        allowWheelInAlternateBuffer,
        isSelectionMode: () => selectionModeRef.current,
        isActiveSession: (name) => activeSessionRef.current === name,
        onData: (rt, data) => sendRuntimeInput(rt, data, !isAutomaticTerminalReport(data)),
        onResize: (rt, cols, rows) => {
          rt.cols = cols
          rt.rows = rows
          sendRuntimeResize(rt, cols, rows)

          if (!isMountedRef.current || activeSessionRef.current !== rt.session) {
            return
          }
          setTermCols(cols)
          setTermRows(rows)
        },
      })

      runtimesRef.current.set(session, runtime)

      const host = hostsRef.current.get(session)
      if (host) {
        openRuntimeInHost(runtime, host)
      }

      // Don't connect immediately — the active-session effect handles
      // connecting the visible tab, and background tabs connect lazily
      // when the user switches to them.  This prevents N simultaneous
      // WebSocket connections on page load from exhausting Chrome's
      // per-origin socket pool (max 6 for HTTP/1.1).
      return runtime
    },
    [allowWheelInAlternateBuffer, fontSize, openRuntimeInHost, sendRuntimeInput, themeId],
  )

  const disposeRuntime = useCallback(
    (runtime: SessionRuntime, reason: string) => {
      clearRuntimeReconnectTimer(runtime)
      clearRuntimeHandshakeTimer(runtime)
      runtime.generation += 1
      closeRuntimeSocket(runtime, reason)
      if (activeSessionRef.current === runtime.session) {
        resetModifiers()
      }
      disposeSessionRuntimeResources(runtime)
      runtimesRef.current.delete(runtime.session)
      hostsRef.current.delete(runtime.session)
      hostCallbacksRef.current.delete(runtime.session)
    },
    [closeRuntimeSocket, resetModifiers],
  )

  const getTerminalHostRef = useCallback(
    (session: string): RefCallback<HTMLDivElement> => {
      const existing = hostCallbacksRef.current.get(session)
      if (existing) {
        return existing
      }

      const callback: RefCallback<HTMLDivElement> = (node) => {
        if (node) {
          hostsRef.current.set(session, node)
        } else {
          hostsRef.current.delete(session)
        }

        const runtime = runtimesRef.current.get(session)
        if (runtime && node) {
          openRuntimeInHost(runtime, node)
        } else if (runtime) {
          cleanupRuntimeHostResizeObserver(runtime)
          runtime.touchWheelDispose.dispose()
          runtime.touchWheelDispose = { dispose: () => undefined }
        }
      }

      hostCallbacksRef.current.set(session, callback)
      return callback
    },
    [openRuntimeInHost],
  )

  // The teardown primitives below act on the active runtime unless a caller
  // names a session. Callers that resume after an await must name the session
  // they captured, or they tear down whichever session became active meanwhile.
  const setConnection = useCallback((next: ConnectionState, detail: string, session?: string) => {
    const activeName = activeSessionRef.current.trim()
    const sessionName = (session ?? activeName).trim()
    if (sessionName !== '') {
      const runtime = runtimesRef.current.get(sessionName)
      if (runtime) {
        // Never regress a connected runtime to 'connecting'. The WebSocket
        // state machine (status.attached) is the authority once connected.
        // External callers can target the wrong runtime when activeSessionRef
        // is stale (e.g. during session creation before React re-renders).
        if (runtime.connectionState === 'connected' && next === 'connecting') {
          return
        }
        runtime.connectionState = next
        runtime.statusDetail = detail
      }
    }

    // The status badge belongs to the visible terminal only.
    if (!isMountedRef.current || sessionName !== activeName) {
      return
    }
    setConnectionState(next)
    setStatusDetail(detail)
  }, [])

  const closeCurrentSocket = useCallback(
    (reason?: string, session?: string) => {
      const sessionName = (session ?? activeSessionRef.current).trim()
      if (sessionName === '') {
        return
      }
      const runtime = runtimesRef.current.get(sessionName)
      if (!runtime) {
        return
      }
      closeRuntimeSocket(runtime, reason)
    },
    [closeRuntimeSocket],
  )

  const resetTerminal = useCallback(
    (session?: string) => {
      const activeName = activeSessionRef.current.trim()
      const sessionName = (session ?? activeName).trim()
      if (sessionName === '') {
        return
      }
      const runtime = runtimesRef.current.get(sessionName)
      if (!runtime) {
        return
      }
      clearRuntimeWriteQueue(runtime)
      runtime.terminal.reset()
      runtime.terminal.clearSelection()
      // Selection and modifier state is shared by the visible terminal only.
      if (sessionName !== activeName) {
        return
      }
      selectionModeRef.current = false
      setSelectionMode(false)
      setHasSelection(false)
      resetModifiers()
    },
    [resetModifiers],
  )

  const fitTerminal = useCallback(() => {
    const sessionName = activeSessionRef.current.trim()
    if (sessionName === '') {
      return
    }
    const runtime = runtimesRef.current.get(sessionName)
    if (!runtime) {
      return
    }
    fitRuntime(runtime)
  }, [fitRuntime])

  const sendKey = useCallback(
    (input: TerminalInput): boolean => {
      const sessionName = activeSessionRef.current.trim()
      if (sessionName === '') {
        return false
      }
      const runtime = runtimesRef.current.get(sessionName)
      if (!runtime) {
        return false
      }
      return sendRuntimeInput(runtime, input)
    },
    [sendRuntimeInput],
  )

  const flushComposition = useCallback(() => {
    const sessionName = activeSessionRef.current.trim()
    if (sessionName === '') return
    const runtime = runtimesRef.current.get(sessionName)
    if (!runtime) return
    const ta = runtime.terminal.textarea
    if (!ta) return

    if (runtime.isComposing) {
      // Dispatch a synthetic compositionend so xterm's CompositionHelper
      // calls _finalizeComposition(true), reads the pending text and sends
      // it to the PTY.  Our compositionend listener then clears the textarea.
      ta.dispatchEvent(new CompositionEvent('compositionend'))
    } else if (ta.value !== '') {
      // No active composition — clear stale text that accumulated from
      // previous composition cycles so the next input starts fresh.
      ta.value = ''
    }
  }, [])

  const applyFontSize = useCallback(
    (size: number) => {
      setFontSize(size)
      localStorage.setItem(FONT_SIZE_KEY, String(size))
      for (const runtime of runtimesRef.current.values()) {
        runtime.terminal.options.fontSize = size
        if (runtime.session === activeSessionRef.current.trim() && runtime.terminal.element) {
          fitRuntime(runtime, { forceRefresh: true })
        }
      }
    },
    [fitRuntime],
  )

  const zoomIn = useCallback(() => {
    setFontSize((prev) => {
      const next = Math.min(prev + 1, MAX_FONT_SIZE)
      if (next !== prev) applyFontSize(next)
      return next
    })
  }, [applyFontSize])

  const zoomOut = useCallback(() => {
    setFontSize((prev) => {
      const next = Math.max(prev - 1, MIN_FONT_SIZE)
      if (next !== prev) applyFontSize(next)
      return next
    })
  }, [applyFontSize])

  const applyTheme = useCallback((id: string) => {
    setThemeId(id)
    const colors = getTerminalTheme(id).colors
    for (const runtime of runtimesRef.current.values()) {
      runtime.terminal.options.theme = colors
      const host = hostsRef.current.get(runtime.session)
      if (host) {
        applyTerminalChrome(host, id)
      }
      if (runtime.terminal.element) {
        runtime.terminal.element.style.backgroundColor = colors.background ?? ''
        refreshRuntimeRenderer(runtime)
      }
    }
  }, [])

  useEffect(() => {
    const metrics = terminalMetricsRef.current
    const runtimes = runtimesRef.current
    const hosts = hostsRef.current
    const callbacks = hostCallbacksRef.current
    Object.defineProperties(metrics, {
      terminals: { configurable: true, enumerable: true, get: () => runtimes.size },
      hostCallbacks: { configurable: true, enumerable: true, get: () => callbacks.size },
      hosts: { configurable: true, enumerable: true, get: () => hosts.size },
      queuedBytes: {
        configurable: true,
        enumerable: true,
        get: () => Array.from(runtimes.values()).reduce((sum, rt) => sum + rt.writeQueueBytes, 0),
      },
      sockets: {
        configurable: true,
        enumerable: true,
        get: () =>
          Array.from(runtimes.values()).filter((rt) => isSocketOpenOrConnecting(rt.socket)).length,
      },
    })
    ;(
      window as typeof window & { __SENTINEL_TERMINAL_METRICS?: unknown }
    ).__SENTINEL_TERMINAL_METRICS = terminalMetricsRef.current
    return () => {
      ;(
        window as typeof window & { __SENTINEL_TERMINAL_METRICS?: unknown }
      ).__SENTINEL_TERMINAL_METRICS = undefined
    }
  }, [])

  useEffect(() => {
    const handler = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      if (typeof id === 'string') {
        applyTheme(id)
      }
    }
    window.addEventListener('sentinel-theme-change', handler)
    return () => {
      window.removeEventListener('sentinel-theme-change', handler)
    }
  }, [applyTheme])

  const focusTerminal = useCallback(() => {
    const sessionName = activeSessionRef.current.trim()
    if (sessionName === '') {
      return
    }
    const runtime = runtimesRef.current.get(sessionName)
    if (!runtime) {
      return
    }
    runtime.terminal.focus()
  }, [])

  const cancelSelection = useCallback(() => {
    const runtime = runtimesRef.current.get(activeSessionRef.current.trim())
    runtime?.terminal.clearSelection()
    runtime?.touchSelectionDispose.dispose()
    if (runtime) {
      runtime.touchSelectionDispose = { dispose: () => undefined }
    }
    selectionModeRef.current = false
    setSelectionMode(false)
    setHasSelection(false)
    runtime?.terminal.focus()
  }, [])

  const enterSelectionMode = useCallback(() => {
    const runtime = runtimesRef.current.get(activeSessionRef.current.trim())
    if (!runtime?.terminal.element) return
    runtime.terminal.clearSelection()
    selectionModeRef.current = true
    setHasSelection(false)
    setSelectionMode(true)
  }, [])

  const copySelection = useCallback(async (): Promise<boolean> => {
    const runtime = runtimesRef.current.get(activeSessionRef.current.trim())
    const text = runtime?.terminal.getSelection() ?? ''
    if (text === '') {
      return false
    }

    const copied = await writeClipboardText(text)
    if (copied) {
      pushToast({
        level: 'success',
        title: 'Terminal selection',
        message: 'Copied to clipboard',
      })
      cancelSelection()
      return true
    }

    pushToast({
      level: 'error',
      title: 'Terminal selection',
      message: 'Clipboard access was denied',
    })
    return false
  }, [cancelSelection, pushToast])

  const prevActiveSessionRef = useRef('')

  useEffect(() => {
    const activeName = activeSession.trim()
    const prevActive = prevActiveSessionRef.current
    activeSessionRef.current = activeSession
    prevActiveSessionRef.current = activeName
    if (prevActive !== activeName) {
      resetModifiers()
      const previousRuntime = runtimesRef.current.get(prevActive)
      previousRuntime?.terminal.clearSelection()
      selectionModeRef.current = false
      setSelectionMode(false)
      setHasSelection(false)
    }
    publishActiveRuntimeState()
    fitTerminal()

    // Disconnect the PREVIOUS session's socket when switching tabs,
    // freeing a Chrome socket pool slot for the new session.
    if (prevActive !== '' && prevActive !== activeName) {
      const prevRuntime = runtimesRef.current.get(prevActive)
      if (prevRuntime) {
        prevRuntime.generation += 1
        clearRuntimeWriteQueue(prevRuntime)
        closeRuntimeSocket(prevRuntime, 'background')
      }
    }

    const runtime = runtimesRef.current.get(activeName)
    if (!runtime) {
      return
    }

    if (!isSocketOpenOrConnecting(runtime.socket) && runtime.reconnectTimer === null) {
      connectRuntime(runtime, { resetTerminal: false })
    }

    refreshRuntimeRenderer(runtime)

    if (
      prevActive !== activeName &&
      !isMobileRef.current &&
      !document.querySelector('[role="dialog"]')
    ) {
      runtime.terminal.focus()
    }
  }, [
    activeEpoch,
    activeSession,
    closeRuntimeSocket,
    connectRuntime,
    fitTerminal,
    publishActiveRuntimeState,
    resetModifiers,
  ])

  useEffect(() => {
    const allowedSessions = new Set(openTabs.filter((session) => session.trim() !== ''))

    const activeName = activeSessionRef.current.trim()
    for (const session of allowedSessions) {
      if (!runtimesRef.current.has(session)) {
        const rt = createRuntime(session)
        // Connect newly created runtimes for the active session so the
        // terminal attaches on initial page load.  Subsequent session
        // switches are handled by the activeSession effect.
        if (session === activeName && !isSocketOpenOrConnecting(rt.socket)) {
          connectRuntime(rt, { resetTerminal: false })
        }
      }
    }

    for (const runtime of [...runtimesRef.current.values()]) {
      if (!allowedSessions.has(runtime.session)) {
        disposeRuntime(runtime, 'tab closed')
      }
    }

    publishActiveRuntimeState()
  }, [connectRuntime, createRuntime, disposeRuntime, openTabs, publishActiveRuntimeState])

  useEffect(() => {
    for (const runtime of runtimesRef.current.values()) {
      runtime.touchWheelDispose.dispose()
      runtime.touchWheelDispose = { dispose: () => undefined }
      if (selectionMode || !isMobile || !allowWheelInAlternateBuffer) {
        continue
      }
      const host = hostsRef.current.get(runtime.session)
      const terminalElement = runtime.terminal.element
      if (!host || !terminalElement) {
        continue
      }
      const screen = terminalElement.querySelector<HTMLElement>('.xterm-screen')
      runtime.touchWheelDispose = attachTouchWheelBridge({
        host,
        dispatchTarget: screen ?? terminalElement,
      })
    }
  }, [allowWheelInAlternateBuffer, isMobile, selectionMode])

  useEffect(() => {
    for (const runtime of runtimesRef.current.values()) {
      runtime.touchSelectionDispose.dispose()
      runtime.touchSelectionDispose = { dispose: () => undefined }
    }
    if (!selectionMode) return

    const runtime = runtimesRef.current.get(activeSessionRef.current.trim())
    const terminalElement = runtime?.terminal.element
    const screen = terminalElement?.querySelector<HTMLElement>('.xterm-screen')
    if (!runtime || !screen) {
      selectionModeRef.current = false
      setSelectionMode(false)
      setHasSelection(false)
      return
    }

    runtime.touchWheelDispose.dispose()
    runtime.touchWheelDispose = { dispose: () => undefined }
    runtime.touchSelectionDispose = attachTouchTerminalSelection({
      screen,
      terminal: runtime.terminal,
      onSelectionChange: setHasSelection,
    })
  }, [activeSession, selectionMode])

  useEffect(() => {
    const onWindowResize = () => {
      fitTerminal()
    }

    window.addEventListener('resize', onWindowResize)
    return () => {
      window.removeEventListener('resize', onWindowResize)
    }
  }, [fitTerminal])

  useEffect(() => {
    if (!window.visualViewport) {
      return
    }
    const vv = window.visualViewport
    const onViewportChange = () => {
      if (!isMobileRef.current) return
      const runtime = runtimesRef.current.get(activeSessionRef.current.trim())
      if (!runtime || !runtime.terminal.element) return
      fitRuntime(runtime)
      if (document.documentElement.classList.contains('keyboard-visible')) {
        runtime.terminal.scrollToBottom()
      }
    }
    vv.addEventListener('resize', onViewportChange)
    vv.addEventListener('scroll', onViewportChange)
    return () => {
      vv.removeEventListener('resize', onViewportChange)
      vv.removeEventListener('scroll', onViewportChange)
    }
  }, [fitRuntime])

  useEffect(() => {
    const refreshRenderer = () => {
      if (document.visibilityState !== 'visible') return
      refreshActiveRuntime()
    }
    document.addEventListener('visibilitychange', refreshRenderer)
    window.addEventListener('focus', refreshRenderer)
    return () => {
      document.removeEventListener('visibilitychange', refreshRenderer)
      window.removeEventListener('focus', refreshRenderer)
    }
  }, [refreshActiveRuntime])

  // Reconnect dead sockets when the tab resumes from background. Only fires
  // on visibilitychange (not focus) to avoid retriggering on every window
  // click, which defeats backoff on flaky connections (mobile / Tailscale).
  // Does not reset backoff — only status.attached should do that.
  useEffect(() => {
    const reconnectOnResume = () => {
      if (document.visibilityState !== 'visible') return
      const sessionName = activeSessionRef.current.trim()
      if (sessionName === '') return
      const runtime = runtimesRef.current.get(sessionName)
      if (!runtime) return
      if (isSocketOpenOrConnecting(runtime.socket)) return
      connectRuntime(runtime, { resetTerminal: false })
    }
    document.addEventListener('visibilitychange', reconnectOnResume)
    return () => {
      document.removeEventListener('visibilitychange', reconnectOnResume)
    }
  }, [connectRuntime])

  useEffect(() => {
    const RENDERER_REFRESH_MS = 5 * 60 * 1000
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      refreshActiveRuntime()
    }, RENDERER_REFRESH_MS)
    return () => window.clearInterval(id)
  }, [refreshActiveRuntime])

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      fitTerminal()
    })
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [fitTerminal, sidebarCollapsed, activeSession])

  useEffect(() => {
    const runtimes = runtimesRef.current
    const hosts = hostsRef.current
    const hostCallbacks = hostCallbacksRef.current
    return () => {
      isMountedRef.current = false
      for (const runtime of [...runtimes.values()]) {
        disposeRuntime(runtime, 'detached')
      }
      runtimes.clear()
      hosts.clear()
      hostCallbacks.clear()
    }
  }, [disposeRuntime])

  const reconnectActiveSession = useCallback(
    (options?: { force?: boolean }) => {
      const sessionName = activeSessionRef.current.trim()
      if (sessionName === '') return
      const runtime = runtimesRef.current.get(sessionName)
      if (!runtime) return
      if (!options?.force && isSocketOpenOrConnecting(runtime.socket)) return
      runtime.reconnect.reset()
      connectRuntime(runtime, {
        force: options?.force === true,
        resetTerminal: false,
      })
    },
    [connectRuntime],
  )

  return {
    getTerminalHostRef,
    connectionState,
    statusDetail,
    termCols,
    termRows,
    setConnection,
    closeCurrentSocket,
    resetTerminal,
    sendKey,
    modifiers,
    toggleModifier,
    lockModifier,
    selectionMode,
    hasSelection,
    enterSelectionMode,
    copySelection,
    cancelSelection,
    flushComposition,
    focusTerminal,
    zoomIn,
    zoomOut,
    reconnectActiveSession,
  }
}
