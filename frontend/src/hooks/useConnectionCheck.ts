import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { checkConnection } from '@/api/meta'
import type { ConnectionHealth, ConnectionIssue } from '@/contexts/ConnectionHealthContext'

export function useConnectionCheck(options: {
  enabled: boolean
  onUnauthorized: () => void
}): ConnectionHealth {
  const { enabled, onUnauthorized } = options
  const [epoch, setEpoch] = useState(0)
  const requestKey = enabled ? epoch : -1
  const [state, setState] = useState(() => ({
    requestKey,
    ready: false,
    checking: enabled,
    issue: null as ConnectionIssue | null,
  }))
  const handleUnauthorized = useEffectEvent(onUnauthorized)

  if (state.requestKey !== requestKey) {
    // A re-check never regresses an approved session: dropping `ready` unmounts
    // the route tree, which destroys every open terminal and its scrollback.
    // Losing authorization (`enabled` going false) is the only way back to the
    // gate. Later failures surface through `issue` instead.
    setState({ requestKey, ready: enabled && state.ready, checking: enabled, issue: null })
  }

  const retry = useCallback(() => {
    setEpoch((value) => value + 1)
  }, [])

  useEffect(() => {
    if (!enabled) return

    const controller = new AbortController()

    void checkConnection(controller.signal)
      .then((result) => {
        if (result.ok) {
          setState((current) =>
            current.requestKey === requestKey ? { ...current, ready: true } : current,
          )
          return
        }
        setState((current) =>
          current.requestKey === requestKey ? { ...current, issue: result.issue } : current,
        )
        if (result.status === 401) {
          handleUnauthorized()
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }
        setState((current) =>
          current.requestKey === requestKey
            ? {
                ...current,
                issue: {
                  code: 'CONNECTION_FAILED',
                  title: 'Sentinel is unreachable',
                  message: 'The server did not answer the connection check.',
                  configPath: '',
                  configuration: '',
                },
              }
            : current,
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setState((current) =>
            current.requestKey === requestKey ? { ...current, checking: false } : current,
          )
        }
      })

    return () => controller.abort()
  }, [enabled, requestKey])

  useEffect(() => {
    const handleOnline = () => retry()
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [retry])

  return useMemo(
    () => ({ ready: state.ready, checking: state.checking, issue: state.issue, retry }),
    [retry, state.checking, state.issue, state.ready],
  )
}
