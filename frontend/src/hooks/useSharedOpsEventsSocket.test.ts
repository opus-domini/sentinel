// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSharedOpsEventsSocket } from './useSharedOpsEventsSocket'

class MockWebSocket {
  static instances: Array<MockWebSocket> = []

  readyState: number = WebSocket.CONNECTING
  send = vi.fn()
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null

  constructor(
    public url: string,
    public protocols?: string | Array<string>,
  ) {
    MockWebSocket.instances.push(this)
  }

  close() {
    this.readyState = WebSocket.CLOSED
    this.onclose?.(new CloseEvent('close'))
  }

  emitOpen() {
    this.readyState = WebSocket.OPEN
    this.onopen?.(new Event('open'))
  }
}

describe('useSharedOpsEventsSocket', () => {
  const originalWebSocket = globalThis.WebSocket
  const setVisibility = (state: DocumentVisibilityState) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    MockWebSocket.instances = []
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket
    setVisibility('visible')
  })

  afterEach(() => {
    cleanup()
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    globalThis.WebSocket = originalWebSocket
  })

  it('force reconnect opens a fresh shared socket for active subscribers', () => {
    const onMessage = vi.fn()
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    const { result } = renderHook(() =>
      useSharedOpsEventsSocket({
        authenticated: true,
        tokenRequired: false,
      }),
    )

    let unsubscribe = () => {}
    act(() => {
      unsubscribe = result.current.subscribe(onMessage)
    })
    expect(MockWebSocket.instances).toHaveLength(1)

    act(() => {
      MockWebSocket.instances[0].emitOpen()
    })
    expect(result.current.connectionState).toBe('connected')

    act(() => {
      result.current.forceReconnect()
    })

    expect(MockWebSocket.instances).toHaveLength(2)
    expect(timeoutSpy).not.toHaveBeenCalled()
    expect(result.current.connectionState).toBe('connecting')

    act(() => {
      unsubscribe()
    })
  })

  it('reconnects active subscribers when tab becomes visible', () => {
    const { result } = renderHook(() =>
      useSharedOpsEventsSocket({ authenticated: true, tokenRequired: false }),
    )
    act(() => {
      result.current.subscribe(vi.fn())
    })
    expect(MockWebSocket.instances).toHaveLength(1)

    act(() => {
      setVisibility('visible')
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('reconnects active subscribers when browser comes online', () => {
    const { result } = renderHook(() =>
      useSharedOpsEventsSocket({ authenticated: true, tokenRequired: false }),
    )
    act(() => {
      result.current.subscribe(vi.fn())
    })

    act(() => {
      window.dispatchEvent(new Event('online'))
    })

    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('does not reconnect while hidden', () => {
    const { result } = renderHook(() =>
      useSharedOpsEventsSocket({ authenticated: true, tokenRequired: false }),
    )
    act(() => {
      result.current.subscribe(vi.fn())
    })

    act(() => {
      setVisibility('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('online'))
    })

    expect(MockWebSocket.instances).toHaveLength(1)
  })

  it('does not reconnect without subscribers', () => {
    renderHook(() => useSharedOpsEventsSocket({ authenticated: true, tokenRequired: false }))

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('online'))
    })

    expect(MockWebSocket.instances).toHaveLength(0)
  })

  it('does not open sockets before the connection check passes', () => {
    const { result, rerender } = renderHook(
      ({ connectionReady }) =>
        useSharedOpsEventsSocket({
          authenticated: true,
          tokenRequired: false,
          connectionReady,
        }),
      { initialProps: { connectionReady: false } },
    )

    act(() => {
      result.current.subscribe(vi.fn())
    })
    expect(MockWebSocket.instances).toHaveLength(0)

    rerender({ connectionReady: true })
    expect(MockWebSocket.instances).toHaveLength(1)
  })

  it('supports bidirectional send and notifies late subscribers when already open', () => {
    const { result } = renderHook(() =>
      useSharedOpsEventsSocket({ authenticated: true, tokenRequired: false }),
    )

    expect(result.current.isOpen()).toBe(false)
    expect(result.current.send({ type: 'presence' })).toBe(false)

    const firstOpen = vi.fn()
    const firstClose = vi.fn()
    let unsub1 = () => {}
    act(() => {
      unsub1 = result.current.subscribe(vi.fn(), { onOpen: firstOpen, onClose: firstClose })
    })
    expect(MockWebSocket.instances).toHaveLength(1)

    act(() => {
      MockWebSocket.instances[0].emitOpen()
    })
    expect(firstOpen).toHaveBeenCalledTimes(1)
    expect(result.current.isOpen()).toBe(true)
    expect(result.current.send({ type: 'presence', session: 'dev' })).toBe(true)
    expect(MockWebSocket.instances[0].send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'presence', session: 'dev' }),
    )

    // Second subscriber joining an already-open shared socket must NOT open a
    // second WebSocket and must receive an immediate onOpen callback.
    const lateOpen = vi.fn()
    let unsub2 = () => {}
    act(() => {
      unsub2 = result.current.subscribe(vi.fn(), { onOpen: lateOpen })
    })
    expect(MockWebSocket.instances).toHaveLength(1)
    expect(lateOpen).toHaveBeenCalledTimes(1)

    act(() => {
      unsub1()
      unsub2()
    })
    expect(result.current.isOpen()).toBe(false)
  })
})
