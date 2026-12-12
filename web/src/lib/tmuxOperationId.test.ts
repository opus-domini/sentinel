import { describe, expect, it, vi } from 'vitest'

import { createTmuxOperationId, isLocalTmuxOperation } from './tmuxOperationId'

describe('createTmuxOperationId', () => {
  it('generates distinct ids for repeated calls', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-08T12:00:00Z'))

    const first = createTmuxOperationId('session-create')
    const second = createTmuxOperationId('session-create')

    expect(first).toMatch(/^session-create-1775649600000-1-/)
    expect(isLocalTmuxOperation(first)).toBe(true)
    expect(second).not.toBe(first)
    expect(isLocalTmuxOperation('session-create-1775649600000-2')).toBe(false)

    vi.useRealTimers()
  })

  it('falls back to a default prefix when the prefix is blank', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-08T12:00:00Z'))

    expect(createTmuxOperationId('   ')).toMatch(/^tmux-op-1775649600000-\d+-\d+$/)

    vi.useRealTimers()
  })
})
