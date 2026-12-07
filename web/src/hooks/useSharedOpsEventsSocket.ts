import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  OpsEventsContextValue,
  OpsEventsSubscriber,
  OpsEventsSubscriptionLifecycle,
} from '@/contexts/OpsEventsContext'
import type { ConnectionState } from '@/types'
import { buildWSProtocols, buildWSURL } from '@/lib/wsAuth'
import { createReconnect } from '@/lib/wsReconnect'

type SubscriberEntry = {
  handler: OpsEventsSubscriber
  lifecycle?: OpsEventsSubscriptionLifecycle
}

/**
 * Manages the single shared bidirectional WebSocket connection to /ws/events
 * for all routes (ops and tmux). The socket activates when at least one
 * subscriber is registered and disconnects when all subscribers are removed.
 * Keeping one connection per tab prevents Chrome's per-origin HTTP/1.1 socket
 * pool from being exhausted and eliminates duplicate event delivery.
 */
export function useSharedOpsEventsSocket(options: {
  authenticated: boolean
  tokenRequired: boolean
  connectionReady?: boolean
}): OpsEventsContextValue {
  const { authenticated, tokenRequired, connectionReady = true } = options
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected')
  const subscribersRef = useRef(new Set<SubscriberEntry>())
  const socketRef = useRef<WebSocket | null>(null)
  const isOpenRef = useRef(false)
  const retryTimerRef = useRef<number | null>(null)
  const reconnectRef = useRef(
    createReconnect({ minDelay: 1_000, maxDelay: 30_000, growth: 2, jitterMax: 300 }),
  )
  const disposedRef = useRef(false)

  const clearRetry = useCallback(() => {
    if (retryTimerRef.current != null) {
      window.clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }, [])

  const notifyLifecycle = useCallback((event: keyof OpsEventsSubscriptionLifecycle) => {
    for (const entry of subscribersRef.current) {
      try {
        entry.lifecycle?.[event]?.()
      } catch {
        // keep stream alive
      }
    }
  }, [])

  const closeActiveSocket = useCallback((suppressOnClose: boolean) => {
    const sock = socketRef.current
    socketRef.current = null
    const wasOpen = isOpenRef.current
    isOpenRef.current = false
    if (sock != null) {
      if (suppressOnClose) {
        sock.onclose = null
      }
      try {
        sock.close()
      } catch {
        // ignore
      }
    }
    return wasOpen
  }, [])

  const disconnect = useCallback(() => {
    clearRetry()
    const wasOpen = closeActiveSocket(true)
    if (wasOpen) {
      notifyLifecycle('onClose')
    }
    setConnectionState('disconnected')
  }, [clearRetry, closeActiveSocket, notifyLifecycle])

  const connect = useCallback(
    function connect() {
      if (disposedRef.current) return
      if (!connectionReady) return
      if (tokenRequired && !authenticated) return
      if (subscribersRef.current.size === 0) return
      if (document.visibilityState === 'hidden') return
      clearRetry()
      setConnectionState('connecting')

      const socket = new WebSocket(buildWSURL('/ws/events'), buildWSProtocols())
      socketRef.current = socket
      isOpenRef.current = false

      socket.onopen = () => {
        if (socketRef.current !== socket) return
        isOpenRef.current = true
        reconnectRef.current.reset()
        setConnectionState('connected')
        notifyLifecycle('onOpen')
      }

      socket.onmessage = (event) => {
        if (socketRef.current !== socket) return
        if (typeof event.data !== 'string') return
        let message: unknown
        try {
          message = JSON.parse(event.data)
        } catch {
          return
        }
        if (typeof message !== 'object' || message === null) return
        for (const entry of subscribersRef.current) {
          try {
            entry.handler(message)
          } catch {
            // keep stream alive
          }
        }
      }

      socket.onerror = () => {
        if (socketRef.current !== socket) return
        setConnectionState('error')
      }

      socket.onclose = () => {
        if (socketRef.current !== socket) return
        socketRef.current = null
        isOpenRef.current = false
        setConnectionState('disconnected')
        notifyLifecycle('onClose')
        if (disposedRef.current || subscribersRef.current.size === 0) return
        clearRetry()
        notifyLifecycle('onReconnectScheduled')
        retryTimerRef.current = window.setTimeout(connect, reconnectRef.current.next())
      }
    },
    [authenticated, clearRetry, connectionReady, notifyLifecycle, tokenRequired],
  )

  const reconnectNow = useCallback(() => {
    if (
      disposedRef.current ||
      !connectionReady ||
      subscribersRef.current.size === 0 ||
      (tokenRequired && !authenticated) ||
      document.visibilityState === 'hidden'
    ) {
      return
    }
    clearRetry()
    reconnectRef.current.reset()
    const wasOpen = closeActiveSocket(true)
    if (wasOpen) {
      notifyLifecycle('onClose')
    }
    connect()
  }, [
    authenticated,
    clearRetry,
    closeActiveSocket,
    connect,
    connectionReady,
    notifyLifecycle,
    tokenRequired,
  ])

  useEffect(() => {
    const handleVisible = () => {
      if (document.visibilityState === 'visible') reconnectNow()
    }
    const handleOnline = () => reconnectNow()
    document.addEventListener('visibilitychange', handleVisible)
    window.addEventListener('online', handleOnline)
    return () => {
      document.removeEventListener('visibilitychange', handleVisible)
      window.removeEventListener('online', handleOnline)
    }
  }, [reconnectNow])

  // Reconnect or disconnect when auth/readiness changes while subscribers exist.
  useEffect(() => {
    if (!connectionReady || (tokenRequired && !authenticated)) {
      if (socketRef.current !== null || retryTimerRef.current !== null) {
        disconnect()
      }
      return
    }
    if (subscribersRef.current.size > 0 && socketRef.current === null) {
      connect()
    }
  }, [authenticated, connectionReady, tokenRequired, connect, disconnect])

  // Cleanup on unmount
  useEffect(() => {
    disposedRef.current = false
    return () => {
      disposedRef.current = true
      disconnect()
    }
  }, [disconnect])

  const subscribe = useCallback(
    (handler: OpsEventsSubscriber, lifecycle?: OpsEventsSubscriptionLifecycle) => {
      const entry: SubscriberEntry = { handler, lifecycle }
      subscribersRef.current.add(entry)
      // Activate connection on first subscriber, or notify late subscribers
      // immediately when the shared socket is already open.
      if (subscribersRef.current.size === 1 && socketRef.current === null) {
        connect()
      } else if (isOpenRef.current) {
        try {
          lifecycle?.onOpen?.()
        } catch {
          // keep stream alive
        }
      }
      return () => {
        subscribersRef.current.delete(entry)
        // Disconnect when last subscriber leaves.
        if (subscribersRef.current.size === 0) {
          disconnect()
        }
      }
    },
    [connect, disconnect],
  )

  const isOpen = useCallback(() => {
    const sock = socketRef.current
    if (sock === null || !isOpenRef.current) {
      return false
    }
    return sock.readyState === undefined || sock.readyState === WebSocket.OPEN
  }, [])

  const send = useCallback(
    (payload: Record<string, unknown>): boolean => {
      const sock = socketRef.current
      if (sock === null || !isOpen()) {
        return false
      }
      try {
        sock.send(JSON.stringify(payload))
        return true
      } catch {
        return false
      }
    },
    [isOpen],
  )

  const forceReconnect = useCallback(() => {
    clearRetry()
    reconnectRef.current.reset()
    const wasOpen = closeActiveSocket(true)
    if (wasOpen) {
      notifyLifecycle('onClose')
    }

    if (
      disposedRef.current ||
      !connectionReady ||
      subscribersRef.current.size === 0 ||
      (tokenRequired && !authenticated) ||
      document.visibilityState === 'hidden'
    ) {
      setConnectionState('disconnected')
      return
    }

    connect()
  }, [
    authenticated,
    clearRetry,
    closeActiveSocket,
    connect,
    connectionReady,
    notifyLifecycle,
    tokenRequired,
  ])

  return useMemo(
    () => ({ connectionState, forceReconnect, isOpen, send, subscribe }),
    [connectionState, forceReconnect, isOpen, send, subscribe],
  )
}
