// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useSessionCRUD } from './useSessionCRUD'
import type { Session } from '@/types'
import type { Dispatch, SetStateAction } from 'react'
import type { ApiFunction, DispatchTabs, RuntimeMetrics, TabsStateRef } from './tmuxTypes'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSession(name: string, overrides?: Partial<Session>): Session {
  return {
    name,
    sessionIdentity: name,
    windows: 1,
    panes: 1,
    attached: 1,
    createdAt: new Date().toISOString(),
    activityAt: new Date().toISOString(),
    command: 'bash',
    hash: 'abc',
    lastContent: '',
    icon: '',
    ...overrides,
  }
}

type MockOptions = {
  api?: ReturnType<typeof vi.fn>
  sessions?: Array<Session>
  activeSession?: string
  openTabs?: Array<string>
}

function createMockOptions(overrides: MockOptions = {}) {
  const sessions = overrides.sessions ?? [makeSession('prod')]
  const activeSession = overrides.activeSession ?? 'prod'
  const openTabs = overrides.openTabs ?? ['prod']

  const api = (overrides.api ?? vi.fn()) as ApiFunction
  const dispatchTabs = vi.fn<DispatchTabs>()
  const setSessions = vi.fn<Dispatch<SetStateAction<Array<Session>>>>()
  const setConnection = vi.fn()
  const closeCurrentSocket = vi.fn()
  const resetTerminal = vi.fn()
  const refreshInspector = vi.fn(() => Promise.resolve())
  const clearPendingInspectorSessionState = vi.fn()
  const pushErrorToast = vi.fn()
  const pushSuccessToast = vi.fn()
  const setTmuxUnavailable = vi.fn()
  const refreshSessionPresets = vi.fn(() => Promise.resolve())

  const tabsStateRef: TabsStateRef = {
    current: { openTabs, activeSession, activeEpoch: 0 },
  }
  const sessionsRef = { current: sessions }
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
  const pendingCreateSessionsRef = { current: new Map<string, string>() }

  return {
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
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useSessionCRUD – createSession', () => {
  it.each(['before', 'missing', 'after'])(
    'opens only the final name with a %s event',
    async (order) => {
      const gate = Promise.withResolvers<{ name: string }>()
      const api = vi
        .fn()
        .mockReturnValueOnce(gate.promise)
        .mockResolvedValue({ sessions: [makeSession('prod'), makeSession('work-1')] })
      const opts = createMockOptions({ api })
      const { result } = renderHook(() => useSessionCRUD(opts))
      const pending = result.current.createSession('work', '/work', 'code', 'alice')
      const init = api.mock.calls[0][1]
      expect(init.method).toBe('POST')
      const body = JSON.parse(init.body)
      expect(body).toMatchObject({ name: 'work', cwd: '/work', icon: 'code', user: 'alice' })
      expect(opts.pendingCreateSessionsRef.current.has('work')).toBe(true)
      const event = { action: 'create', session: 'work-1', operationId: body.operationId }
      if (order === 'before') expect(result.current.handleTmuxSessionsEvent(event)).toBe(true)
      expect(opts.dispatchTabs).not.toHaveBeenCalled()
      await act(async () => {
        gate.resolve({ name: 'work-1' })
        await pending
      })
      if (order === 'after') expect(result.current.handleTmuxSessionsEvent(event)).toBe(true)
      expect(opts.pendingCreateSessionsRef.current.size).toBe(0)
      expect(
        opts.dispatchTabs.mock.calls.map(([d]) => d).filter((d) => d.type === 'activate'),
      ).toEqual([{ type: 'activate', session: 'work-1' }])
      expect(api).toHaveBeenCalledTimes(2)
    },
  )
  it('keeps a later manual selection while a new session is being created', async () => {
    const gate = Promise.withResolvers<{ name: string }>()
    const api = vi
      .fn()
      .mockReturnValueOnce(gate.promise)
      .mockResolvedValue({ sessions: ['prod', 'chosen', 'work'].map((name) => makeSession(name)) })
    const opts = createMockOptions({ api })
    const { result } = renderHook(() => useSessionCRUD(opts))
    const pending = result.current.createSession('work', '')
    act(() => result.current.activateSession('chosen'))
    await act(async () => {
      gate.resolve({ name: 'work' })
      await pending
    })
    expect(
      opts.dispatchTabs.mock.calls.map(([d]) => d).filter((d) => d.type === 'activate'),
    ).toEqual([{ type: 'activate', session: 'chosen' }])
    expect(opts.pendingCreateSessionsRef.current.size).toBe(0)
  })
  it('bounds a lost create reply and reconciles without repeating the command', async () => {
    const abort = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(abort.signal)
    try {
      const api = vi
        .fn()
        .mockImplementationOnce(
          (_url: string, init: RequestInit) =>
            new Promise((_, reject) =>
              init.signal?.addEventListener('abort', () => reject(new Error('timeout'))),
            ),
        )
        .mockResolvedValue({ sessions: [makeSession('prod'), makeSession('work-1')] })
      const opts = createMockOptions({ api })
      const { result } = renderHook(() => useSessionCRUD(opts))
      const pending = result.current.createSession('work', '')
      expect(timeout).toHaveBeenCalledWith(10_000)
      await act(async () => {
        abort.abort()
        await expect(pending).rejects.toThrow('timeout')
      })
      expect(opts.pendingCreateSessionsRef.current.size).toBe(0)
      expect(api.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1)
      expect(opts.dispatchTabs).toHaveBeenCalledWith({ type: 'sync', sessions: ['prod', 'work-1'] })
    } finally {
      timeout.mockRestore()
    }
  })
})

describe('useSessionCRUD – killSession', () => {
  it('closes only a session whose removal is live', async () => {
    const api = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue({ sessions: [] })
    const opts = createMockOptions({ api })
    const { result } = renderHook(() => useSessionCRUD(opts))
    await act(() => result.current.killSession('prod'))
    expect(JSON.parse(api.mock.calls[0][1].body).sessionIdentity).toBe('prod')
    expect(opts.dispatchTabs).toHaveBeenCalledWith({ type: 'sync', sessions: [] })
    expect(opts.closeCurrentSocket).toHaveBeenCalledWith('active session removed')
  })
  it('does not close an already confirmed replacement on late delete', async () => {
    const gate = Promise.withResolvers<void>()
    const replacement = makeSession('prod', { sessionIdentity: 'second' })
    const api = vi
      .fn()
      .mockReturnValueOnce(gate.promise)
      .mockResolvedValue({ sessions: [replacement] })
    const opts = createMockOptions({ api })
    const { result } = renderHook(() => useSessionCRUD(opts))
    const request = result.current.killSession('prod')
    opts.sessionsRef.current = [replacement]
    await act(async () => {
      gate.resolve()
      await request
    })
    expect(opts.dispatchTabs).toHaveBeenCalledWith({ type: 'sync', sessions: ['prod'] })
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
  })
  it('changes the session name only once the same runtime is live under the new name', async () => {
    const gate = Promise.withResolvers<void>()
    const api = vi
      .fn()
      .mockReturnValueOnce(gate.promise)
      .mockResolvedValue({
        sessions: [
          makeSession('other', { sessionIdentity: 'prod' }),
          makeSession('prod', { sessionIdentity: 'reused' }),
        ],
      })
    const opts = createMockOptions({ api })
    const { result } = renderHook(() => useSessionCRUD(opts))
    act(() => {
      result.current.handleOpenRenameDialogForSession('prod')
      result.current.setRenameValue('other')
    })
    const pending = result.current.handleSubmitRename()
    expect(opts.dispatchTabs).not.toHaveBeenCalled()
    await act(async () => {
      gate.resolve()
      await pending
    })
    expect(opts.dispatchTabs).toHaveBeenCalledWith({
      type: 'rename',
      oldName: 'prod',
      newName: 'other',
    })
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
  })
})

describe('useSessionCRUD – refreshSessions', () => {
  it('never changes the PTY state on a session read failure or a duplicate rename', async () => {
    const api = vi
      .fn()
      .mockRejectedValueOnce(Error('HTTP 503'))
      .mockResolvedValue({ sessions: [makeSession('dev'), makeSession('prod')] })
    const opts = createMockOptions({
      api,
      sessions: [makeSession('dev'), makeSession('prod')],
      activeSession: 'dev',
    })
    const { result } = renderHook(() => useSessionCRUD(opts))
    await act(() => result.current.refreshSessions())
    expect(opts.pushErrorToast).toHaveBeenCalledWith('Refresh Sessions', 'HTTP 503')
    await act(() => result.current.refreshSessions())
    act(() => {
      result.current.handleOpenRenameDialogForSession('dev')
      result.current.setRenameValue('prod')
    })
    await expect(result.current.handleSubmitRename()).rejects.toThrow('already exists')
    expect(opts.setConnection).not.toHaveBeenCalled()
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
  })
  it('preserves a session only when its account was unavailable or a create is pending', async () => {
    const api = vi
      .fn()
      .mockResolvedValueOnce({ sessions: [], unavailableUsers: [''] })
      .mockResolvedValue({ sessions: [] })
    const opts = createMockOptions({
      api,
      sessions: [makeSession('dev')],
      activeSession: 'dev',
      openTabs: ['dev'],
    })
    const { result } = renderHook(() => useSessionCRUD(opts))
    await act(() => result.current.refreshSessions())
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
    opts.pendingCreateSessionsRef.current.set('dev', new Date().toISOString())
    await act(() => result.current.refreshSessions())
    expect(opts.closeCurrentSocket).not.toHaveBeenCalled()
    opts.pendingCreateSessionsRef.current.clear()
    await act(() => result.current.refreshSessions())
    expect(opts.closeCurrentSocket).toHaveBeenCalledWith('active session removed')
    expect(opts.dispatchTabs).toHaveBeenLastCalledWith({ type: 'sync', sessions: [] })
  })
  it('removes the active session when it disappears after the terminal is connected', async () => {
    const api = vi.fn().mockResolvedValue({
      sessions: [makeSession('Home')],
    })
    const opts = createMockOptions({
      api,
      sessions: [makeSession('Hugo'), makeSession('Home')],
      activeSession: 'Hugo',
      openTabs: ['Hugo'],
    })

    const { result } = renderHook(() => useSessionCRUD(opts))

    await act(async () => {
      await result.current.refreshSessions()
    })

    expect(opts.closeCurrentSocket).toHaveBeenCalledWith('active session removed')
    expect(opts.resetTerminal).toHaveBeenCalled()
    expect(opts.setConnection).toHaveBeenCalledWith('disconnected', 'active session removed')
    expect(opts.dispatchTabs).toHaveBeenCalledWith({
      type: 'sync',
      sessions: ['Home'],
    })
  })
})
