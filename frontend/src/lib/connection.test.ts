import { describe, expect, it } from 'vitest'

import { connectionDotClass, connectionLabel } from './connection'
import type { ConnectionState } from '@/types'

const states: Array<ConnectionState> = ['connected', 'connecting', 'disconnected', 'error']

describe('connectionDotClass', () => {
  it.each(states)('returns a non-empty class string for "%s"', (state) => {
    const result = connectionDotClass(state)
    expect(result).toBeTruthy()
    expect(typeof result).toBe('string')
  })

  it('returns correct class for connected', () => {
    expect(connectionDotClass('connected')).toContain('ok')
  })

  it('returns correct class for connecting', () => {
    expect(connectionDotClass('connecting')).toContain('warning')
  })

  it('returns correct class for error', () => {
    expect(connectionDotClass('error')).toContain('destructive')
  })

  it('returns correct class for disconnected', () => {
    expect(connectionDotClass('disconnected')).toContain('muted-foreground')
  })
})

describe('connectionLabel', () => {
  it.each([
    ['connected', 'Connected'],
    ['connecting', 'Connecting'],
    ['disconnected', 'Disconnected'],
    ['error', 'Connection error'],
  ] as Array<[ConnectionState, string]>)('returns "%s" → "%s"', (state, expected) => {
    expect(connectionLabel(state)).toBe(expected)
  })
})
