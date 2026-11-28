// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, apiRequest, apiRequestWithResponse } from './client'

describe('apiRequest', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    globalThis.fetch = vi.fn()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function mockFetch(status: number, body: unknown, headers?: Headers): void {
    ;(globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      headers: headers ?? new Headers(),
      json: () => Promise.resolve(body),
    })
  }

  it('returns unwrapped data on success', async () => {
    mockFetch(200, { data: { sessions: ['a', 'b'] } })

    const data = await apiRequest<{ sessions: Array<string> }>('/api/tmux/sessions')

    expect(data).toEqual({ sessions: ['a', 'b'] })
  })

  it('returns response headers via apiRequestWithResponse', async () => {
    mockFetch(200, { data: { ok: true } }, new Headers({ ETag: '"rev-1"' }))

    const { data, response } = await apiRequestWithResponse<{ ok: boolean }>('/api/ops/settings')

    expect(data).toEqual({ ok: true })
    expect(response.headers.get('ETag')).toBe('"rev-1"')
  })

  it('does not send authorization header', async () => {
    mockFetch(200, { data: {} })

    await apiRequest('/api/tmux/sessions')

    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[1].headers.Authorization).toBeUndefined()
  })

  it('sends same-origin credentials', async () => {
    mockFetch(200, { data: {} })

    await apiRequest('/api/test')

    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[1].credentials).toBe('same-origin')
  })

  it('throws with error message from response body', async () => {
    mockFetch(400, { error: { message: 'invalid session name' } })

    await expect(apiRequest('/api/tmux/sessions')).rejects.toThrow('invalid session name')
  })

  it('preserves status, code, and details from API errors', async () => {
    mockFetch(409, {
      error: {
        code: 'RUNBOOK_TARGET_BUSY',
        message: 'target is busy',
        details: { job: 'job-1' },
      },
    })

    const error = await apiRequest('/api/test').catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 409,
      code: 'RUNBOOK_TARGET_BUSY',
      details: { job: 'job-1' },
    })
  })

  it('throws with HTTP status when no error message in body', async () => {
    mockFetch(500, {})

    await expect(apiRequest('/api/test')).rejects.toThrow('HTTP 500')
  })

  it('returns full payload when response has no data key', async () => {
    mockFetch(200, { something: 'else' })

    const data = await apiRequest('/api/test')

    expect(data).toEqual({ something: 'else' })
  })

  it('merges custom headers from init', async () => {
    mockFetch(200, { data: {} })

    await apiRequest('/api/test', {
      headers: { 'X-Custom': 'value' },
    })

    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[1].headers['X-Custom']).toBe('value')
    expect(call[1].headers['Content-Type']).toBe('application/json')
  })

  it('passes method and body from init', async () => {
    mockFetch(201, { data: { name: 'new' } })

    await apiRequest('/api/tmux/sessions', {
      method: 'POST',
      body: JSON.stringify({ name: 'new' }),
    })

    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[0]).toBe('/api/tmux/sessions')
    expect(call[1].method).toBe('POST')
    expect(call[1].body).toBe('{"name":"new"}')
  })

  it('passes AbortSignal from init to fetch', async () => {
    mockFetch(200, { data: {} })
    const controller = new AbortController()

    await apiRequest('/api/test', { signal: controller.signal })

    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[1].signal).toBe(controller.signal)
  })

  it('handles non-JSON error response gracefully', async () => {
    ;(globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 502,
      headers: new Headers(),
      json: () => Promise.reject(new Error('not json')),
    })

    await expect(apiRequest('/api/test')).rejects.toThrow('HTTP 502')
  })
})
