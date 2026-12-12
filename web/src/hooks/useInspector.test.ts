// @vitest-environment jsdom
import { createElement } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { useInspector } from './useInspector'
import type { ReactNode } from 'react'
import { buildPendingSplitPaneID } from '@/lib/tmuxInspectorOptimistic'
import { tmuxInspectorQueryKey } from '@/lib/tmuxQueryCache'
import type { PaneInfo, Session, WindowInfo } from '@/types'
import type { ApiFunction, RuntimeMetrics, TabsStateRef } from './tmuxTypes'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWindow(overrides?: Partial<WindowInfo>): WindowInfo {
  return {
    session: 'dev',
    index: 0,
    tmuxWindowId: `@${overrides?.index ?? 0}`,
    name: 'main',
    displayName: 'main',
    active: true,
    panes: 1,
    ...overrides,
  }
}

function makePane(overrides?: Partial<PaneInfo>): PaneInfo {
  return {
    session: 'dev',
    tmuxWindowId: `@${overrides?.windowIndex ?? 0}`,
    windowActive: (overrides?.windowIndex ?? 0) === 0,
    windowIndex: 0,
    paneIndex: 0,
    paneId: '%1',
    title: 'shell',
    active: true,
    tty: '/dev/pts/1',
    ...overrides,
  }
}

function makeSession(name: string): Session {
  return {
    name,
    sessionIdentity: 'live',
    windows: 2,
    panes: 2,
    attached: 1,
    createdAt: new Date().toISOString(),
    activityAt: new Date().toISOString(),
    command: 'bash',
    hash: 'abc',
    lastContent: '',
    icon: '',
  }
}

/**
 * Build an API mock that returns the given windows and panes for inspector
 * endpoints, and resolves successfully for select-window / select-pane.
 */
function makeApi(windows: Array<WindowInfo>, panes: Array<PaneInfo>) {
  return vi.fn((url: string) => {
    if (typeof url === 'string' && url.includes('/windows')) {
      return Promise.resolve({ windows })
    }
    if (typeof url === 'string' && url.includes('/panes')) {
      return Promise.resolve({ panes })
    }
    // select-window / select-pane — resolve void
    return Promise.resolve(undefined)
  }) as unknown as ApiFunction
}

type MockOptions = {
  api?: ApiFunction
  activeSession?: string
  windows?: Array<WindowInfo>
  panes?: Array<PaneInfo>
}

function createMockOptions(overrides: MockOptions = {}) {
  const windows = overrides.windows ?? [
    makeWindow({ index: 0, active: true }),
    makeWindow({ index: 1, name: 'alt', active: false }),
  ]
  const panes = overrides.panes ?? [
    makePane({ windowIndex: 0, paneId: '%1', active: true }),
    makePane({ windowIndex: 1, paneId: '%2', paneIndex: 0, active: true }),
  ]
  const raw = overrides.api ?? makeApi(windows, panes)
  const api: ApiFunction = async <T>(url: string, init?: RequestInit) => {
    const response = await raw<T>(url, init)
    if (url.endsWith('/windows') || url.endsWith('/panes'))
      return { sessionIdentity: 'live', degraded: false, ...response }
    return response
  }
  const activeSession = overrides.activeSession ?? 'dev'

  const tabsStateRef: TabsStateRef = {
    current: { openTabs: [activeSession], activeSession, activeEpoch: 0 },
  }
  const sessionsRef = { current: [makeSession(activeSession)] }
  const runtimeMetricsRef: { current: RuntimeMetrics } = {
    current: {
      wsMessages: 0,
      wsReconnects: 0,
      wsOpenCount: 0,
      wsCloseCount: 0,
      sessionsRefreshCount: 0,
      inspectorRefreshCount: 0,
      fallbackRefreshCount: 0,
      deltaSyncCount: 0,
      deltaSyncErrors: 0,
      deltaOverflowCount: 0,
    },
  }

  return {
    api,
    inputSessionRef: { current: '' },
    tabsStateRef,
    sessionsRef,
    runtimeMetricsRef,
    activeSession,
    setTmuxUnavailable: vi.fn(),
    setSessions: vi.fn(),
    refreshSessions: vi.fn(async (onLive?: (data: { sessions: Array<Session> }) => void) => {
      onLive?.({ sessions: windows.length > 1 ? [makeSession(activeSession)] : [] })
    }),
    pushErrorToast: vi.fn(),
    pushSuccessToast: vi.fn(),
    setConnection: vi.fn(),
    dispatchTabs: vi.fn(),
    closeCurrentSocket: vi.fn(),
    resetTerminal: vi.fn(),
  }
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return {
    queryClient,
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  }
}

// ---------------------------------------------------------------------------
// Tests — selectWindow optimistic override
// ---------------------------------------------------------------------------

describe('useInspector – selectWindow', () => {
  it('sets optimistic window override immediately', async () => {
    const opts = createMockOptions()
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    // Wait for initial refreshInspector to settle
    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    act(() => {
      result.current.selectWindow(result.current.windows[1])
    })

    expect(result.current.activeWindowIndexOverride).toBe(1)
  })

  it('clears override on API error and shows error', async () => {
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true }),
            makeWindow({ index: 1, name: 'alt', active: false }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      return Promise.reject(new Error('tmux select-window failed'))
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    await act(async () => {
      result.current.selectWindow(result.current.windows[1])
      // Allow the rejection to propagate
      await vi.waitFor(() => {
        expect(opts.pushErrorToast).toHaveBeenCalled()
      })
    })

    expect(result.current.activeWindowIndexOverride).toBeNull()
    expect(opts.pushErrorToast).toHaveBeenCalledWith('Switch Window', 'tmux select-window failed')
  })
})

describe('useInspector – reorderWindows', () => {
  it('sends stable tmux window ids to the reorder endpoint', async () => {
    const apiMock = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/windows/order')) {
        expect(init?.method).toBe('PATCH')
        expect(init?.body).toBe(
          JSON.stringify({ windowIds: ['@2', '@1'], sessionIdentity: 'live' }),
        )
        return Promise.resolve(undefined)
      }
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true, tmuxWindowId: '@1' }),
            makeWindow({
              index: 1,
              name: 'runner',
              displayName: 'runner',
              active: false,
              tmuxWindowId: '@2',
            }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ tmuxWindowId: '@1', windowIndex: 0, paneId: '%1', active: true }),
            makePane({ tmuxWindowId: '@2', windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      return Promise.resolve(undefined)
    })
    const api = apiMock as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows).toHaveLength(2)
    })

    act(() => {
      result.current.reorderWindows('@2', '@1')
    })

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        '/api/tmux/sessions/dev/windows/order',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ windowIds: ['@2', '@1'], sessionIdentity: 'live' }),
        }),
      )
    })
  })

  it('rejects live rows without runtime identities before a reorder', async () => {
    const opts = createMockOptions({
      windows: [makeWindow({ tmuxWindowId: undefined }), makeWindow({ index: 1, active: false })],
    })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })
    await waitFor(() => expect(result.current.inspectorError).toContain('Refresh'))
    expect(result.current.inputReady).toBe(false)
    expect(result.current.windows).toEqual([])
  })
})

describe('useInspector – window presentation stability', () => {
  it('preserves managed launcher presentation across degraded refreshes', async () => {
    let refreshCount = 0
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        refreshCount += 1
        if (refreshCount === 1) {
          return Promise.resolve({
            windows: [
              makeWindow({
                index: 0,
                name: 'claude',
                displayName: 'Claude Code',
                displayIcon: 'bot',
                tmuxWindowId: '@1',
                managed: true,
                managedWindowId: 'managed-1',
                launcherId: 'launcher-1',
              }),
            ],
          })
        }
        return Promise.resolve({
          windows: [
            makeWindow({
              index: 0,
              name: 'claude',
              displayName: 'claude',
              tmuxWindowId: '@1',
              managed: false,
            }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [makePane({ tmuxWindowId: '@1', windowIndex: 0, paneId: '%1', active: true })],
        })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows[0]?.displayName).toBe('Claude Code')
    })

    await act(async () => {
      await result.current.refreshInspector('dev', { background: true })
    })

    expect(result.current.windows[0]).toMatchObject({
      displayName: 'Claude Code',
      displayIcon: 'bot',
      managed: true,
      managedWindowId: 'managed-1',
      launcherId: 'launcher-1',
    })
  })

  it('does not leak launcher presentation to a different runtime window at the same index', async () => {
    let refreshCount = 0
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        refreshCount += 1
        if (refreshCount === 1) {
          return Promise.resolve({
            windows: [
              makeWindow({
                index: 0,
                name: 'claude',
                displayName: 'Claude Code',
                displayIcon: 'bot',
                tmuxWindowId: '@1',
                managed: true,
                managedWindowId: 'managed-1',
                launcherId: 'launcher-1',
              }),
            ],
          })
        }
        return Promise.resolve({
          windows: [
            makeWindow({
              index: 0,
              name: 'shell',
              displayName: 'shell',
              tmuxWindowId: '@2',
              managed: false,
            }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({
              tmuxWindowId: refreshCount === 1 ? '@1' : '@2',
              windowIndex: 0,
              paneId: '%1',
              active: true,
            }),
          ],
        })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows[0]?.displayName).toBe('Claude Code')
    })

    await act(async () => {
      await result.current.refreshInspector('dev', { background: true })
    })

    expect(result.current.windows[0]).toMatchObject({
      name: 'shell',
      displayName: 'shell',
      tmuxWindowId: '@2',
      managed: false,
    })
    expect(result.current.windows[0]?.displayIcon).toBeUndefined()
    expect(result.current.windows[0]?.managedWindowId).toBeUndefined()
    expect(result.current.windows[0]?.launcherId).toBeUndefined()
  })

  it('keeps unmanaged windows in sync with tmux renames on the same runtime window', async () => {
    let refreshCount = 0
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        refreshCount += 1
        if (refreshCount === 1) {
          return Promise.resolve({
            windows: [
              makeWindow({
                index: 0,
                name: 'shell',
                displayName: 'shell',
                tmuxWindowId: '@1',
                managed: false,
              }),
            ],
          })
        }
        return Promise.resolve({
          windows: [
            makeWindow({
              index: 0,
              name: 'runner',
              displayName: 'runner',
              tmuxWindowId: '@1',
              managed: false,
            }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [makePane({ tmuxWindowId: '@1', windowIndex: 0, paneId: '%1', active: true })],
        })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows[0]?.displayName).toBe('shell')
    })

    await act(async () => {
      await result.current.refreshInspector('dev', { background: true })
    })

    expect(result.current.windows[0]).toMatchObject({
      name: 'runner',
      displayName: 'runner',
      tmuxWindowId: '@1',
      managed: false,
    })
  })

  it('normalizes optional fields before exposing a coherent pair to the strips', async () => {
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            {
              session: 'dev',
              tmuxWindowId: '@0',
              index: 0,
              name: 'runner',
              displayName: undefined,
              active: true,
              panes: 1,
            },
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            {
              session: 'dev',
              tmuxWindowId: '@0',
              windowIndex: 0,
              windowActive: true,
              paneIndex: 0,
              paneId: '%1',
              title: undefined,
              active: true,
              tty: '/dev/pts/1',
              currentPath: '/workspace',
              currentCommand: 'vim',
              startCommand: 'bash',
            },
          ],
        })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows).toHaveLength(1)
      expect(result.current.panes).toHaveLength(1)
    })

    expect(result.current.windows[0]).toMatchObject({
      name: 'runner',
      displayName: 'runner',
    })
    expect(result.current.panes[0]).toMatchObject({
      paneId: '%1',
      title: '',
      currentPath: '/workspace',
      currentCommand: 'vim',
      startCommand: 'bash',
    })
  })

  it('aborts an in-flight inspector refresh when the active session changes', async () => {
    let firstSignal: AbortSignal | undefined
    let windowsFetchCount = 0
    const api = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        windowsFetchCount += 1
        if (windowsFetchCount === 1) {
          firstSignal = init?.signal ?? undefined
          return new Promise(() => {})
        }
        return Promise.resolve({ windows: [makeWindow({ session: 'ops', index: 0 })] })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({ panes: [makePane({ session: 'ops', paneId: '%9' })] })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { rerender } = renderHook(
      ({ activeSession }) => useInspector({ ...opts, activeSession }),
      { wrapper, initialProps: { activeSession: 'dev' } },
    )

    await waitFor(() => expect(firstSignal).toBeDefined())

    act(() => {
      opts.tabsStateRef.current.activeSession = 'ops'
      rerender({ activeSession: 'ops' })
    })

    await waitFor(() => expect(firstSignal?.aborted).toBe(true))
  })

  it('keeps the last valid snapshot during a transient refresh failure', async () => {
    let resolveSecondWindows: ((value: { windows: Array<WindowInfo> }) => void) | null = null
    let rejectSecondWindows: ((reason?: unknown) => void) | null = null
    let windowsFetchCount = 0

    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        windowsFetchCount += 1
        if (windowsFetchCount === 1) {
          return Promise.resolve({
            windows: [makeWindow({ index: 0, active: true })],
          })
        }
        return new Promise<{ windows: Array<WindowInfo> }>((resolve, reject) => {
          resolveSecondWindows = resolve
          rejectSecondWindows = reject
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
        })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows).toHaveLength(1)
    })

    let refreshPromise: Promise<void> | undefined
    act(() => {
      refreshPromise = result.current.refreshInspector('dev')
    })

    expect(result.current.inspectorLoading).toBe(false)
    expect(result.current.inspectorError).toBe('')

    await act(async () => {
      rejectSecondWindows?.(new TypeError('Failed to fetch'))
      await refreshPromise
    })

    expect(result.current.windows).toHaveLength(1)
    expect(result.current.windows[0]?.displayName).toBe('main')
    expect(result.current.inspectorLoading).toBe(false)
    expect(result.current.inspectorError).toBe('')

    act(() => {
      refreshPromise = result.current.refreshInspector('dev')
    })

    await act(async () => {
      resolveSecondWindows?.({
        windows: [
          makeWindow({
            index: 0,
            name: 'runner',
            displayName: 'runner',
            active: true,
          }),
        ],
      })
      await refreshPromise
    })

    expect(result.current.windows[0]?.displayName).toBe('runner')
    expect(result.current.inspectorError).toBe('')
  })
})

// ---------------------------------------------------------------------------
// Tests — refreshInspector override reconciliation
// ---------------------------------------------------------------------------

describe('useInspector – refreshInspector override reconciliation', () => {
  it('clears stale override when no mutation is in-flight', async () => {
    const windows = [
      makeWindow({ index: 0, active: false }),
      makeWindow({ index: 1, name: 'alt', active: true }),
    ]
    const panes = [
      makePane({ windowIndex: 0, windowActive: false, paneId: '%1', active: true }),
      makePane({ windowIndex: 1, windowActive: true, paneId: '%2', active: true }),
    ]
    const api = makeApi(windows, panes)
    const opts = createMockOptions({ api, windows, panes })
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    // Wait for initial refresh
    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    // Manually set an override (simulating a previous selectWindow that
    // already completed its API call — selectInFlightRef = 0)
    act(() => {
      result.current.setActiveWindowIndexOverride(0)
    })
    expect(result.current.activeWindowIndexOverride).toBe(0)

    // Trigger refreshInspector — server says window 1 is active
    await act(async () => {
      await result.current.refreshInspector('dev')
    })

    // Override should be cleared because selectInFlightRef is 0
    expect(result.current.activeWindowIndexOverride).toBeNull()
  })

  it('preserves override when mutation is in-flight', async () => {
    // API that never resolves select-window (simulating in-flight), and
    // returns stale data for /windows (window 0 active) until resolved.
    let resolveSelectWindow: (() => void) | null = null
    let serverConfirmed = false
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: !serverConfirmed }),
            makeWindow({
              index: 1,
              name: 'alt',
              active: serverConfirmed,
            }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({
              windowIndex: 0,
              windowActive: !serverConfirmed,
              paneId: '%1',
              active: true,
            }),
            makePane({
              windowIndex: 1,
              windowActive: serverConfirmed,
              paneId: '%2',
              active: true,
            }),
          ],
        })
      }
      // select-window: return a promise that we control
      return new Promise<void>((resolve) => {
        resolveSelectWindow = resolve
      })
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    // Start selectWindow — API call hangs (selectInFlightRef > 0)
    act(() => {
      result.current.selectWindow(result.current.windows[1])
    })
    expect(result.current.activeWindowIndexOverride).toBe(1)

    // Trigger refreshInspector while mutation is in-flight — server says
    // window 0 is still active (hasn't caught up yet)
    await act(async () => {
      await result.current.refreshInspector('dev')
    })

    // Override should be PRESERVED because selectInFlightRef > 0
    expect(result.current.activeWindowIndexOverride).toBe(1)

    // Now resolve the select-window API call and mark server as confirmed
    await act(async () => {
      serverConfirmed = true
      resolveSelectWindow?.()
      await vi.waitFor(() => {
        expect(resolveSelectWindow).not.toBeNull()
      })
    })

    // After the server confirms (window 1 now active), refreshInspector
    // clears the override and resets selectInFlightRef
    await act(async () => {
      await result.current.refreshInspector('dev')
    })
    expect(result.current.activeWindowIndexOverride).toBeNull()
  })
})

describe('useInspector – selectPane', () => {
  it('preserves pane override until backend confirms pane selection', async () => {
    let resolveSelectPane: (() => void) | null = null
    let serverConfirmed = false
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [makeWindow({ index: 0, panes: 2, active: true })],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({
              windowIndex: 0,
              paneId: '%1',
              active: !serverConfirmed,
            }),
            makePane({
              windowIndex: 0,
              paneId: '%2',
              paneIndex: 1,
              active: serverConfirmed,
            }),
          ],
        })
      }
      return new Promise<void>((resolve) => {
        resolveSelectPane = resolve
      })
    }) as unknown as ApiFunction

    const opts = createMockOptions({
      api,
      windows: [makeWindow({ index: 0, active: true })],
      panes: [
        makePane({ windowIndex: 0, paneId: '%1', active: true }),
        makePane({ windowIndex: 0, paneId: '%2', paneIndex: 1, active: false }),
      ],
    })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.panes.length).toBe(2)
    })

    act(() => {
      result.current.selectPane('%2')
    })
    expect(result.current.activePaneIDOverride).toBe('%2')

    await act(async () => {
      await result.current.refreshInspector('dev')
    })
    expect(result.current.activePaneIDOverride).toBe('%2')

    await act(async () => {
      serverConfirmed = true
      resolveSelectPane?.()
      await vi.waitFor(() => {
        expect(resolveSelectPane).not.toBeNull()
      })
    })

    await act(async () => {
      await result.current.refreshInspector('dev')
    })
    expect(result.current.activePaneIDOverride).toBeNull()
  })
})

describe('useInspector – optimistic createWindow', () => {
  it('seeds a pending pane placeholder for the new window', async () => {
    const never = new Promise<void>(() => {})
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true }),
            makeWindow({ index: 1, name: 'alt', active: false }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/new-window')) {
        return never
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(2)
    })

    act(() => {
      result.current.createWindow()
    })

    const pendingPaneID = buildPendingSplitPaneID('dev', 2, 0)
    expect(result.current.activeWindowIndexOverride).toBe(2)
    expect(result.current.activePaneIDOverride).toBe(pendingPaneID)
    expect(
      result.current.panes.some(
        (paneInfo) =>
          paneInfo.paneId === pendingPaneID && paneInfo.windowIndex === 2 && paneInfo.active,
      ),
    ).toBe(true)
  })

  it('reconciles once on HTTP completion with a correlated event', async () => {
    const apiMock = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true }),
            makeWindow({ index: 1, name: 'alt', active: false }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/new-window')) {
        expect(init?.method).toBe('POST')
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
        expect(body).toMatchObject({
          operationId: expect.stringMatching(/^window-create-/),
        })
        return Promise.resolve(undefined)
      }
      return Promise.resolve(undefined)
    })
    const api = apiMock as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(2)
    })

    act(() => {
      result.current.createWindow()
    })

    expect(opts.refreshSessions).not.toHaveBeenCalled()

    const request = apiMock.mock.calls.find(
      ([url]) => typeof url === 'string' && url.includes('/new-window'),
    )?.[1]
    const body = typeof request?.body === 'string' ? JSON.parse(request.body) : null

    act(() => {
      const handled = result.current.handleTmuxInspectorEvent?.({
        action: 'new-window',
        session: 'dev',
        index: 2,
        operationId: body?.operationId,
      })
      expect(handled).toBe(true)
    })

    await waitFor(() => expect(opts.refreshSessions).toHaveBeenCalledTimes(1))
  })

  it('rolls back the optimistic window and reports the failure when the create fails', async () => {
    const apiMock = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true }),
            makeWindow({ index: 1, name: 'alt', active: false }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/new-window')) {
        return Promise.reject(new Error('tmux refused the new window'))
      }
      return Promise.resolve(undefined)
    })
    const api = apiMock as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(2)
    })

    await act(async () => {
      await result.current.createWindow()
    })

    expect(opts.pushErrorToast).toHaveBeenCalledWith('New Window', 'tmux refused the new window')
    expect(opts.refreshSessions).toHaveBeenCalled()
    await waitFor(() => {
      expect(result.current.windows.some((windowInfo) => windowInfo.index === 2)).toBe(false)
    })
  })
})

describe('useInspector – splitPane', () => {
  it('reconciles once on HTTP completion with a correlated event', async () => {
    const apiMock = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true }),
            makeWindow({ index: 1, name: 'alt', active: false }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/split-pane')) {
        expect(init?.method).toBe('POST')
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
        expect(body).toMatchObject({
          paneId: '%1',
          direction: 'vertical',
          operationId: expect.stringMatching(/^pane-split-/),
        })
        return Promise.resolve(undefined)
      }
      return Promise.resolve(undefined)
    })
    const api = apiMock as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.panes.length).toBe(2)
    })

    act(() => {
      result.current.splitPane('vertical')
    })

    expect(opts.refreshSessions).not.toHaveBeenCalled()

    const request = apiMock.mock.calls.find(
      ([url]) => typeof url === 'string' && url.includes('/split-pane'),
    )?.[1]
    const body = typeof request?.body === 'string' ? JSON.parse(request.body) : null

    act(() => {
      const handled = result.current.handleTmuxInspectorEvent?.({
        action: 'split-pane',
        session: 'dev',
        paneId: '%1',
        createdId: '%9',
        operationId: body?.operationId,
      })
      expect(handled).toBe(true)
    })

    await waitFor(() => expect(opts.refreshSessions).toHaveBeenCalledTimes(1))
  })
})

describe('useInspector – session switch hygiene', () => {
  it('closes rename dialogs when the active session changes', async () => {
    let currentActiveSession = 'dev'
    const opts = createMockOptions()
    const { wrapper } = createWrapper()
    const { result, rerender } = renderHook(
      () => useInspector({ ...opts, activeSession: currentActiveSession }),
      { wrapper },
    )

    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    act(() => {
      result.current.handleOpenRenameWindow(result.current.windows[0]!)
    })
    expect(result.current.renameWindowDialogOpen).toBe(true)

    currentActiveSession = 'ops'
    opts.tabsStateRef.current.activeSession = 'ops'
    rerender()

    expect(result.current.renameWindowDialogOpen).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Tests — generation invalidation (stale refreshInspector race)
// ---------------------------------------------------------------------------

describe('useInspector – selectWindow invalidates stale refreshInspector', () => {
  it('discards a refreshInspector that started before selectWindow', async () => {
    // Track fetch calls to /windows so we can control timing
    let windowsFetchCount = 0
    let resolveSlowWindows: ((v: unknown) => void) | null = null

    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        windowsFetchCount++
        if (windowsFetchCount <= 1) {
          // First call (initial refresh) — resolve immediately
          return Promise.resolve({
            windows: [
              makeWindow({ index: 0, active: true }),
              makeWindow({ index: 1, name: 'alt', active: false }),
            ],
          })
        }
        // Second call (the stale refresh) — delay so we can interleave
        return new Promise((resolve) => {
          resolveSlowWindows = resolve
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      // select-window — resolve immediately
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    // Wait for initial refresh to complete
    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    // Start a refreshInspector — it will hang on the /windows fetch
    let refreshPromise: Promise<void> | undefined
    act(() => {
      refreshPromise = result.current.refreshInspector('dev', {
        background: true,
      })
    })

    // While the refresh is awaiting /windows, user clicks selectWindow(1).
    // This bumps inspectorGenerationRef, invalidating the in-flight refresh.
    act(() => {
      result.current.selectWindow(result.current.windows[1])
    })
    expect(result.current.activeWindowIndexOverride).toBe(1)

    // Now resolve the slow /windows fetch — the stale refresh should bail
    // when it checks the generation, leaving the override intact.
    await act(async () => {
      resolveSlowWindows?.({
        windows: [
          makeWindow({ index: 0, active: true }),
          makeWindow({ index: 1, name: 'alt', active: false }),
        ],
      })
      await refreshPromise
    })

    // Override MUST be preserved — the stale refresh was discarded
    expect(result.current.activeWindowIndexOverride).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Tests — applyInspectorProjectionPatches override clearing
// ---------------------------------------------------------------------------

describe('useInspector – applyInspectorProjectionPatches', () => {
  it('uses server read order to distinguish delayed activity from newer external changes', async () => {
    const opts = createMockOptions()
    opts.sessionsRef.current[0].readStartedUs = 200
    const { wrapper, queryClient } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })
    await waitFor(() => expect(result.current.inputReady).toBe(true))
    const key = tmuxInspectorQueryKey('dev')
    queryClient.setQueryData(key, { ...queryClient.getQueryData<object>(key), readStartedUs: 200 })
    for (const capturedUs of [180, 220]) {
      act(() => {
        const hint = result.current.applyInspectorProjectionPatches([
          { session: 'dev', windows: [], capturedUs },
        ])
        const sessions = result.current.applySessionActivityPatches([
          { name: 'dev', windows: 99, capturedUs },
        ])
        expect(hint).toBe(capturedUs === 220)
        expect(sessions.structureChanged).toBe(capturedUs === 220)
      })
    }
    expect(result.current.windows.length).toBe(2)
  })

  it('keeps an override when a stale receipt omits that window', async () => {
    const opts = createMockOptions()
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    // Set override to window index 1
    act(() => {
      result.current.setActiveWindowIndexOverride(1)
    })
    expect(result.current.activeWindowIndexOverride).toBe(1)

    // Apply a patch that removes window index 1
    act(() => {
      result.current.applyInspectorProjectionPatches([
        {
          session: 'dev',
          windows: [
            {
              session: 'dev',
              index: 0,
              name: 'main',
              active: true,
              panes: 1,
            },
          ],
          panes: [
            {
              session: 'dev',
              windowIndex: 0,
              paneIndex: 0,
              paneId: '%1',
              title: 'shell',
              active: true,
              tty: '/dev/pts/1',
            },
          ],
        },
      ])
    })

    expect(result.current.windows).toHaveLength(2)
    expect(result.current.activeWindowIndexOverride).toBe(1)
  })

  it('keeps override when overridden window still exists', async () => {
    const opts = createMockOptions()
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBeGreaterThan(0)
    })

    // Set override to window index 1
    act(() => {
      result.current.setActiveWindowIndexOverride(1)
    })

    // Apply a patch where window 1 still exists but the server says window
    // 0 is active (divergence). Override should NOT be cleared by patches.
    act(() => {
      result.current.applyInspectorProjectionPatches([
        {
          session: 'dev',
          windows: [
            {
              session: 'dev',
              index: 0,
              name: 'main',
              active: true,
              panes: 1,
            },
            {
              session: 'dev',
              index: 1,
              name: 'alt',
              active: false,
              panes: 1,
            },
          ],
          panes: [
            {
              session: 'dev',
              windowIndex: 0,
              paneIndex: 0,
              paneId: '%1',
              title: 'shell',
              active: true,
              tty: '/dev/pts/1',
            },
            {
              session: 'dev',
              windowIndex: 1,
              paneIndex: 0,
              paneId: '%2',
              title: 'shell',
              active: false,
              tty: '/dev/pts/2',
            },
          ],
        },
      ])
    })

    // Override should be kept — the window still exists
    expect(result.current.activeWindowIndexOverride).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Tests — closeWindow (session cleanup when last window dies)
// ---------------------------------------------------------------------------

describe('useInspector – closeWindow', () => {
  it('keeps a survivor moved into the closed window slot before the reply', async () => {
    const windows = [makeWindow(), makeWindow({ index: 1, active: false })]
    const panes = [makePane(), makePane({ windowIndex: 1, paneId: '%2' })]
    const opts = createMockOptions({ windows, panes })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })
    await waitFor(() => expect(result.current.windows).toHaveLength(2))
    const target = result.current.windows[1]
    windows[1] = makeWindow({ index: 1, tmuxWindowId: '@3', active: false })
    panes[1] = makePane({ windowIndex: 1, tmuxWindowId: '@3', paneId: '%3' })
    act(() => result.current.closeWindow(target))
    await waitFor(() =>
      expect(result.current.windows.map((w) => w.tmuxWindowId)).toEqual(['@0', '@3']),
    )
    expect(result.current.panes.map((p) => p.paneId)).toEqual(['%1', '%3'])
    expect(result.current.inputReady).toBe(true)
  })

  it('moves focus off the session when its last window is closed', async () => {
    const opts = createMockOptions({
      windows: [makeWindow({ index: 0, active: true })],
      panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
    })
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(1)
    })

    await act(async () => {
      result.current.closeWindow(result.current.windows[0])
      await waitFor(() => {
        expect(opts.dispatchTabs).toHaveBeenCalledWith({
          type: 'close',
          session: 'dev',
        })
      })
    })

    expect(result.current.windows).toEqual([])
    expect(result.current.panes).toEqual([])
    expect(result.current.activeWindowIndexOverride).toBeNull()
    expect(result.current.activePaneIDOverride).toBeNull()
    expect(opts.closeCurrentSocket).toHaveBeenCalledWith('last window closed', 'dev')
    expect(opts.resetTerminal).toHaveBeenCalledWith('dev')
    expect(opts.setConnection).toHaveBeenCalledWith('disconnected', 'last window closed', 'dev')
  })

  it('tears down the session that ended, not the one activated mid-flight', async () => {
    let settleKill: () => void = () => undefined
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({ windows: [makeWindow({ index: 0, active: true })] })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
        })
      }
      if (typeof url === 'string' && url.includes('/kill-window')) {
        return new Promise<undefined>((resolve) => {
          settleKill = () => resolve(undefined)
        })
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction
    const opts = createMockOptions({
      api,
      windows: [makeWindow({ index: 0, active: true })],
      panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
    })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows).toHaveLength(1)
    })

    act(() => {
      result.current.closeWindow(result.current.windows[0])
    })

    // The user switches to another session while the kill is still in flight.
    opts.tabsStateRef.current = {
      openTabs: ['dev', 'other'],
      activeSession: 'other',
      activeEpoch: 1,
    }

    await act(async () => {
      settleKill()
      await waitFor(() => {
        expect(opts.dispatchTabs).toHaveBeenCalledWith({ type: 'close', session: 'dev' })
      })
    })

    expect(opts.closeCurrentSocket).toHaveBeenCalledWith('last window closed', 'dev')
    expect(opts.resetTerminal).toHaveBeenCalledWith('dev')
    expect(opts.setConnection).toHaveBeenCalledWith('disconnected', 'last window closed', 'dev')
    expect(opts.closeCurrentSocket).not.toHaveBeenCalledWith('last window closed', 'other')
    expect(opts.resetTerminal).not.toHaveBeenCalledWith('other')
  })

  it('keeps the session recoverable when closing the last window fails', async () => {
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({ windows: [makeWindow({ index: 0, active: true })] })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
        })
      }
      if (typeof url === 'string' && url.includes('/kill-window')) {
        return Promise.reject(new Error('tmux kill-window failed'))
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction
    const opts = createMockOptions({
      api,
      windows: [makeWindow({ index: 0, active: true })],
      panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
    })
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(1)
    })

    await act(async () => {
      result.current.closeWindow(result.current.windows[0])
      await waitFor(() => {
        expect(opts.pushErrorToast).toHaveBeenCalledWith('Kill Window', 'tmux kill-window failed')
      })
    })

    expect(result.current.windows).toHaveLength(1)
    expect(result.current.panes).toHaveLength(1)
    expect(opts.closeCurrentSocket).not.toHaveBeenCalledWith('last window closed')
    expect(opts.resetTerminal).not.toHaveBeenCalled()
    expect(opts.dispatchTabs).not.toHaveBeenCalledWith({ type: 'close', session: 'dev' })
  })

  it('keeps focus on the session when a non-final window is closed', async () => {
    const opts = createMockOptions({
      windows: [
        makeWindow({ index: 0, active: true }),
        makeWindow({ index: 1, name: 'alt', active: false }),
      ],
      panes: [
        makePane({ windowIndex: 0, paneId: '%1', active: true }),
        makePane({ windowIndex: 1, paneId: '%2', active: true }),
      ],
    })
    const { wrapper } = createWrapper()

    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(2)
    })

    act(() => {
      result.current.closeWindow(result.current.windows[0])
    })

    expect(result.current.windows.length).toBe(1)
    expect(result.current.activeWindowIndexOverride).toBeNull()
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
    expect(opts.resetTerminal).not.toHaveBeenCalled()
    expect(opts.dispatchTabs).not.toHaveBeenCalled()
  })
})

describe('useInspector – closePane', () => {
  it('removes the session, tab, terminal and cached inspector after its last pane closes', async () => {
    const opts = createMockOptions({
      windows: [makeWindow({ index: 0, active: true })],
      panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
    })
    const { queryClient, wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.panes).toHaveLength(1)
    })
    queryClient.setQueryData(tmuxInspectorQueryKey('dev'), {
      windows: result.current.windows,
      panes: result.current.panes,
    })
    expect(queryClient.getQueryData(tmuxInspectorQueryKey('dev'))).toBeDefined()

    await act(async () => {
      result.current.closePane('%1')
      await waitFor(() => {
        expect(opts.dispatchTabs).toHaveBeenCalledWith({
          type: 'close',
          session: 'dev',
        })
      })
    })

    expect(result.current.windows).toEqual([])
    expect(result.current.panes).toEqual([])
    expect(result.current.activeWindowIndexOverride).toBeNull()
    expect(result.current.activePaneIDOverride).toBeNull()
    expect(opts.closeCurrentSocket).toHaveBeenCalledWith('last pane closed', 'dev')
    expect(opts.resetTerminal).toHaveBeenCalledWith('dev')
    expect(opts.setConnection).toHaveBeenCalledWith('disconnected', 'last pane closed', 'dev')
    expect(queryClient.getQueryData(tmuxInspectorQueryKey('dev'))).toBeUndefined()

    const removeSession = opts.setSessions.mock.calls.at(-1)?.[0]
    expect(typeof removeSession).toBe('function')
    if (typeof removeSession === 'function') {
      expect(removeSession([makeSession('dev')])).toEqual([])
    }
  })

  it('keeps the session recoverable when closing its last pane fails', async () => {
    const api = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({ windows: [makeWindow({ index: 0, active: true })] })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
        })
      }
      if (typeof url === 'string' && url.includes('/kill-pane')) {
        return Promise.reject(new Error('tmux kill-pane failed'))
      }
      return Promise.resolve(undefined)
    }) as unknown as ApiFunction
    const opts = createMockOptions({
      api,
      windows: [makeWindow({ index: 0, active: true })],
      panes: [makePane({ windowIndex: 0, paneId: '%1', active: true })],
    })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.panes).toHaveLength(1)
    })

    await act(async () => {
      result.current.closePane('%1')
      await waitFor(() => {
        expect(opts.pushErrorToast).toHaveBeenCalledWith('Kill Pane', 'tmux kill-pane failed')
      })
    })

    expect(result.current.windows).toHaveLength(1)
    expect(result.current.panes).toHaveLength(1)
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
    expect(opts.resetTerminal).not.toHaveBeenCalled()
    expect(opts.dispatchTabs).not.toHaveBeenCalledWith({ type: 'close', session: 'dev' })
  })
})

describe('useInspector – splitPane rollback', () => {
  it('rolls back the optimistic pane and reports the failure when the split fails', async () => {
    const apiMock = vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/windows')) {
        return Promise.resolve({
          windows: [
            makeWindow({ index: 0, active: true }),
            makeWindow({ index: 1, name: 'alt', active: false }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        return Promise.resolve({
          panes: [
            makePane({ windowIndex: 0, paneId: '%1', active: true }),
            makePane({ windowIndex: 1, paneId: '%2', active: true }),
          ],
        })
      }
      if (typeof url === 'string' && url.includes('/split-pane')) {
        return Promise.reject(new Error('tmux refused the split'))
      }
      return Promise.resolve(undefined)
    })
    const api = apiMock as unknown as ApiFunction

    const opts = createMockOptions({ api })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.panes.length).toBe(2)
    })

    await act(async () => {
      await result.current.splitPane('vertical')
    })

    expect(opts.pushErrorToast).toHaveBeenCalledWith('Split Pane', 'tmux refused the split')
    expect(opts.refreshSessions).toHaveBeenCalled()
    await waitFor(() => {
      expect(
        result.current.panes.some((paneInfo) => paneInfo.paneId.startsWith('__pending_split__')),
      ).toBe(false)
    })
  })
})

// ---------------------------------------------------------------------------
// Tests — convergence timeout (window create and pane split share the protocol)
// ---------------------------------------------------------------------------

const convergenceTimeoutMs = 4_000

describe('useInspector – convergence timeout', () => {
  it('rolls back the optimistic window when the correlated event never arrives', async () => {
    const opts = createMockOptions()
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(2)
    })

    vi.useFakeTimers()
    try {
      await act(async () => {
        await result.current.createWindow()
      })

      expect(result.current.windows.some((windowInfo) => windowInfo.index === 2)).toBe(true)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(convergenceTimeoutMs)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(opts.pushErrorToast).toHaveBeenCalledWith(
      'New Window',
      'timed out waiting for window creation confirmation',
    )
    expect(result.current.windows.some((windowInfo) => windowInfo.index === 2)).toBe(false)
  })

  it('rolls back the optimistic split when the correlated event never arrives', async () => {
    const opts = createMockOptions()
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.panes.length).toBe(2)
    })

    vi.useFakeTimers()
    try {
      await act(async () => {
        await result.current.splitPane('vertical')
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(convergenceTimeoutMs)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(opts.pushErrorToast).toHaveBeenCalledWith(
      'Split Pane',
      'timed out waiting for pane split confirmation',
    )
    expect(
      result.current.panes.some((paneInfo) => paneInfo.paneId.startsWith('__pending_split__')),
    ).toBe(false)
  })

  it('settles quietly when the event lands and the window converges', async () => {
    let created = false
    let operationId = ''
    const apiMock = vi.fn((url: string, init?: RequestInit) => {
      if (typeof url === 'string' && url.includes('/new-window')) {
        created = true
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
        operationId = body?.operationId ?? ''
        return Promise.resolve(undefined)
      }
      if (typeof url === 'string' && url.includes('/windows')) {
        const windows = [
          makeWindow({ index: 0, active: !created }),
          makeWindow({ index: 1, name: 'alt', active: false }),
        ]
        if (created) {
          windows.push(makeWindow({ index: 2, name: 'new', displayName: 'new', active: true }))
        }
        return Promise.resolve({ windows })
      }
      if (typeof url === 'string' && url.includes('/panes')) {
        const panes = [
          makePane({ windowIndex: 0, windowActive: !created, paneId: '%1', active: true }),
          makePane({ windowIndex: 1, windowActive: false, paneId: '%2', active: true }),
        ]
        if (created) {
          panes.push(makePane({ windowIndex: 2, windowActive: true, paneId: '%3', active: true }))
        }
        return Promise.resolve({ panes })
      }
      return Promise.resolve(undefined)
    })

    const opts = createMockOptions({ api: apiMock as unknown as ApiFunction })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })

    await waitFor(() => {
      expect(result.current.windows.length).toBe(2)
    })

    vi.useFakeTimers()
    try {
      await act(async () => {
        await result.current.createWindow()
      })

      await act(async () => {
        result.current.handleTmuxInspectorEvent?.({
          action: 'new-window',
          session: 'dev',
          index: 2,
          operationId,
        })
        await vi.advanceTimersByTimeAsync(convergenceTimeoutMs)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(opts.pushErrorToast).not.toHaveBeenCalled()
    expect(result.current.windows.some((windowInfo) => windowInfo.index === 2)).toBe(true)
  })
})

describe('live inspector ownership', () => {
  it('preserves live structure across delayed empty, split and middle-close receipts', async () => {
    const opts = createMockOptions({
      windows: [
        makeWindow({ tmuxWindowId: '@1', panes: 2 }),
        makeWindow({ index: 2, active: false, tmuxWindowId: '@3' }),
      ],
      panes: [
        makePane({ tmuxWindowId: '@1' }),
        makePane({ paneIndex: 1, paneId: '%2', active: false, tmuxWindowId: '@1' }),
        makePane({ windowIndex: 2, paneId: '%3', tmuxWindowId: '@3' }),
      ],
    })
    const { wrapper, queryClient } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })
    await waitFor(() => expect(result.current.panes).toHaveLength(3))
    vi.useFakeTimers()
    try {
      for (const windows of [
        [],
        [makeWindow({ tmuxWindowId: '@1' })],
        [makeWindow({ tmuxWindowId: '@2', index: 1 })],
      ]) {
        setTimeout(
          () =>
            result.current.applyInspectorProjectionPatches([
              {
                session: 'dev',
                windows,
                panes: windows.length
                  ? [makePane({ active: false, revision: 4, seenRevision: 4 })]
                  : [],
              },
            ]),
          1000,
        )
        act(() => {
          vi.advanceTimersByTime(1000)
        })
        expect(result.current.windows.map((w) => w.index)).toEqual([0, 2])
        expect(result.current.panes).toHaveLength(3)
        expect(result.current.panes[0].active).toBe(true)
        expect(queryClient.getQueryData(tmuxInspectorQueryKey('dev'))).toMatchObject({
          windows: result.current.windows,
          panes: result.current.panes,
        })
      }
      expect(result.current.panes[0].seenRevision).toBe(4)
    } finally {
      vi.useRealTimers()
    }
  })
  it('discards the old activation before starting a read, including A to B to A', async () => {
    const api = vi.fn(async (url: string) => {
      const session = url.includes('/ops/') ? 'ops' : 'dev'
      return url.endsWith('/windows')
        ? { windows: [makeWindow({ session })] }
        : { panes: [makePane({ session })] }
    })
    const opts = createMockOptions({ api: api as ApiFunction })
    const { wrapper } = createWrapper()
    const { result, rerender } = renderHook(
      ({ activeSession }) => useInspector({ ...opts, activeSession }),
      { wrapper, initialProps: { activeSession: 'dev' } },
    )
    await waitFor(() => expect(result.current.panes[0]?.session).toBe('dev'))
    const stale = result.current.refreshInspector
    for (const activeSession of ['ops', 'dev']) {
      opts.tabsStateRef.current.activeSession = activeSession
      rerender({ activeSession })
      await waitFor(() => expect(result.current.panes[0]?.session).toBe(activeSession))
      api.mockClear()
      await act(() => stale('dev', { force: true }))
      expect(api).not.toHaveBeenCalled()
      expect(result.current.windows[0].session).toBe(activeSession)
    }
  })
})

it('keeps the apparent last session when another window arrived before close', async () => {
  const opts = createMockOptions({ windows: [makeWindow()], panes: [makePane()] })
  opts.refreshSessions.mockImplementation(async (onLive) => {
    onLive?.({ sessions: [makeSession('dev')] })
  })
  const { wrapper } = createWrapper()
  const { result } = renderHook(() => useInspector(opts), { wrapper })
  await waitFor(() => expect(result.current.windows).toHaveLength(1))
  act(() => {
    result.current.closeWindow(result.current.windows[0])
  })
  await waitFor(() => expect(opts.refreshSessions).toHaveBeenCalled())
  expect(opts.dispatchTabs).not.toHaveBeenCalled()
  expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
})

it('serializes selection, keeps only the last queued intent and gates input across a late failure', async () => {
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  const selections: Array<string> = []
  let active = 0
  const api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('select-window')) {
      const id = JSON.parse(String(init?.body)).tmuxWindowId
      selections.push(id)
      if (selections.length === 1) return first.promise
      active = 2
      return second.promise
    }
    if (url.endsWith('/windows'))
      return { windows: [0, 1, 2].map((index) => makeWindow({ index, active: index === active })) }
    return {
      panes: [0, 1, 2].map((windowIndex) =>
        makePane({ windowIndex, windowActive: windowIndex === active, paneId: `%${windowIndex}` }),
      ),
    }
  })
  const opts = createMockOptions({ api: api as ApiFunction })
  const { wrapper } = createWrapper()
  const { result } = renderHook(() => useInspector(opts), { wrapper })
  await waitFor(() => expect(result.current.inputReady).toBe(true))
  act(() => {
    result.current.selectWindow(result.current.windows[1])
    result.current.selectWindow(result.current.windows[0])
    result.current.selectWindow(result.current.windows[2])
  })
  expect(opts.inputSessionRef.current).toBe('')
  expect(selections).toEqual(['@1'])
  await act(async () => {
    first.reject(new Error('late'))
  })
  expect(result.current.activeWindowIndexOverride).toBe(2)
  expect(selections).toEqual(['@1', '@2'])
  expect(opts.inputSessionRef.current).toBe('')
  await act(async () => {
    second.resolve()
  })
  expect(opts.inputSessionRef.current).toBe('dev')
  expect(result.current.windows[2].active).toBe(true)
  expect(opts.pushErrorToast).not.toHaveBeenCalled()
})

it.each(['reorder', 'selection'])(
  'rejects equal-sized windows with a changed %s across reads and retries just once',
  async (change) => {
    let swapped = false
    const api = vi.fn(async (url: string) =>
      url.endsWith('/windows')
        ? { windows: [makeWindow(), makeWindow({ index: 1, active: false })] }
        : {
            panes: [0, 1].map((windowIndex) =>
              makePane({
                windowIndex,
                tmuxWindowId: `@${swapped && change === 'reorder' ? 1 - windowIndex : windowIndex}`,
                windowActive: windowIndex === (swapped && change === 'selection' ? 1 : 0),
                paneId: `%${windowIndex}`,
              }),
            ),
          },
    )
    const opts = createMockOptions({ api: api as ApiFunction })
    const { wrapper } = createWrapper()
    const { result } = renderHook(() => useInspector(opts), { wrapper })
    await waitFor(() => expect(result.current.inputReady).toBe(true))
    const previous = result.current.panes
    api.mockClear()
    swapped = true
    await act(() => result.current.refreshInspector('dev'))
    expect(api).toHaveBeenCalledTimes(4)
    expect(result.current.panes).toBe(previous)
    expect(result.current.inputReady).toBe(false)
    expect(result.current.inspectorError).toContain('Refresh')
  },
)

it('replaces a selection during confirmation without reopening input on a stale read', async () => {
  const first = Promise.withResolvers<void>()
  let active = 0
  const selected: Array<string> = []
  const api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/select-window')) {
      const id = JSON.parse(String(init?.body)).tmuxWindowId
      selected.push(id)
      active = Number(id.slice(1))
      return
    }
    const atRead = active
    if (url.endsWith('/windows')) {
      if (atRead === 1) await first.promise
      return { windows: [0, 1, 2].map((index) => makeWindow({ index, active: index === atRead })) }
    }
    return {
      panes: [0, 1, 2].map((windowIndex) =>
        makePane({ windowIndex, windowActive: windowIndex === atRead, paneId: `%${windowIndex}` }),
      ),
    }
  })
  const opts = createMockOptions({ api: api as ApiFunction })
  const { wrapper } = createWrapper()
  const { result } = renderHook(() => useInspector(opts), { wrapper })
  await waitFor(() => expect(result.current.inputReady).toBe(true))
  await act(async () => result.current.selectWindow(result.current.windows[1]))
  expect(opts.inputSessionRef.current).toBe('')
  await act(async () => result.current.selectWindow(result.current.windows[2]))
  expect(selected).toEqual(['@1', '@2'])
  await act(async () => first.resolve())
  expect(result.current.windows.filter((w) => w.active).map((w) => w.tmuxWindowId)).toEqual(['@2'])
  expect(result.current.panes.find((p) => p.windowActive)?.paneId).toBe('%2')
  expect(opts.inputSessionRef.current).toBe('dev')
})
it('blocks input immediately on active target divergence but ignores a receipt', async () => {
  const opts = createMockOptions()
  const { wrapper } = createWrapper()
  const { result } = renderHook(() => useInspector(opts), { wrapper })
  await waitFor(() => expect(result.current.inputReady).toBe(true))
  const patch = [
    {
      session: 'dev',
      windows: [makeWindow({ active: false }), makeWindow({ index: 1, active: true })],
    },
  ]
  act(() => {
    result.current.applyInspectorProjectionPatches(patch)
  })
  expect(opts.inputSessionRef.current).toBe('dev')
  act(() => {
    result.current.applyInspectorProjectionPatches(patch, 'activity')
  })
  expect(opts.inputSessionRef.current).toBe('')
  expect(result.current.windows[0].active).toBe(true)
})
it('removes the optimistic target after a rejected create even if the next read fails', async () => {
  let offline = false
  const api = vi.fn(async (url: string) => {
    if (url.endsWith('new-window')) {
      offline = true
      throw Error('refused')
    }
    if (offline) throw new TypeError('Failed to fetch')
    return url.endsWith('/windows') ? { windows: [makeWindow()] } : { panes: [makePane()] }
  })
  const opts = createMockOptions({ api: api as ApiFunction })
  const { wrapper } = createWrapper()
  const { result } = renderHook(() => useInspector(opts), { wrapper })
  await waitFor(() => expect(result.current.inputReady).toBe(true))
  await act(() => result.current.createWindow())
  expect(result.current.windows.map((w) => w.tmuxWindowId)).toEqual(['@0'])
  expect(result.current.panes.map((p) => p.paneId)).toEqual(['%1'])
  expect(result.current.activePaneIDOverride).toBeNull()
  expect(result.current.inspectorError).not.toBe('')
})

it('checks newer activity against the first in-flight pair before enabling input', async () => {
  const first = Promise.withResolvers<void>()
  let reads = 0
  let active = 0
  const api = vi.fn(async (url: string) => {
    const chosen = active
    if (url.endsWith('/windows')) {
      if (++reads === 1) await first.promise
      return {
        readStartedUs: chosen ? 300 : 100,
        windows: [0, 1].map((index) => makeWindow({ index, active: index === chosen })),
      }
    }
    return {
      readStartedUs: chosen ? 300 : 100,
      panes: [0, 1].map((windowIndex) =>
        makePane({ windowIndex, windowActive: windowIndex === chosen, paneId: `%${windowIndex}` }),
      ),
    }
  })
  const opts = createMockOptions({ api: api as ApiFunction })
  const { wrapper } = createWrapper()
  const ready: Array<number> = []
  const { result } = renderHook(
    () => {
      const inspector = useInspector(opts)
      if (inspector.inputReady) ready.push(inspector.windows.find((w) => w.active)!.index)
      return inspector
    },
    { wrapper },
  )
  await waitFor(() => expect(reads).toBe(1))
  active = 1
  await act(async () => {
    result.current.applyInspectorProjectionPatches(
      [
        {
          session: 'dev',
          capturedUs: 200,
          windows: [makeWindow({ active: false }), makeWindow({ index: 1, active: true })],
        },
      ],
      'activity',
    )
    first.resolve()
  })
  expect(reads).toBe(2)
  expect(ready).toContain(1)
  expect(ready).not.toContain(0)
})
