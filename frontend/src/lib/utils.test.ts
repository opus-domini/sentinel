import { describe, expect, it } from 'vitest'

import { toErrorMessage } from './utils'

describe('toErrorMessage', () => {
  it('returns the error message for non-empty Error instances', () => {
    expect(toErrorMessage(new Error('disk full'), 'fallback')).toBe('disk full')
  })

  it('returns fallback for blank or non-Error values', () => {
    expect(toErrorMessage(new Error('   '), 'fallback')).toBe('fallback')
    expect(toErrorMessage('boom', 'fallback')).toBe('fallback')
    expect(toErrorMessage(null, 'fallback')).toBe('fallback')
  })
})
