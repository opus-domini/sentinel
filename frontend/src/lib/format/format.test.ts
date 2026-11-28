import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  formatBytes,
  formatCompactRelativeTime,
  formatDurationLong,
  formatInteger,
  formatPercentValue,
  formatTimestamp,
} from './index'

describe('format/number', () => {
  it('formats byte values across units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(-10)).toBe('0 B')
    expect(formatBytes(undefined)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(1024 * 1024 * 250)).toBe('250 MB')
  })

  it('formats percentage values safely', () => {
    expect(formatPercentValue(12.345)).toBe('12.3%')
    expect(formatPercentValue(12.345, 2)).toBe('12.35%')
    expect(formatPercentValue(-1)).toBe('-')
    expect(formatPercentValue(null)).toBe('-')
  })

  it('formats non-negative integers using the requested locale', () => {
    expect(formatInteger(0, 'en-US')).toBe('0')
    expect(formatInteger(-5, 'en-US')).toBe('0')
    expect(formatInteger(Number.NaN, 'en-US')).toBe('0')
    expect(formatInteger(12345.9, 'en-US')).toBe('12,345')
  })
})

describe('format/time', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('formats compact relative timestamps for sidebar items', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-27T12:00:00Z'))

    expect(formatCompactRelativeTime('')).toBe('-')
    expect(formatCompactRelativeTime('not-a-date')).toBe('-')
    expect(formatCompactRelativeTime('2026-07-27T11:59:30Z')).toBe('now')
    expect(formatCompactRelativeTime('2026-07-27T11:45:00Z')).toBe('15m')
    expect(formatCompactRelativeTime('2026-07-27T09:00:00Z')).toBe('3h')
    expect(formatCompactRelativeTime('2026-07-25T12:00:00Z')).toBe('2d')
    expect(formatCompactRelativeTime('2026-07-13T12:00:00Z')).toBe('2w')
    expect(formatCompactRelativeTime('2026-05-01T12:00:00Z')).toBe('2mo')
    expect(formatCompactRelativeTime('2024-07-27T12:00:00Z')).toBe('2y')
  })

  it('formats timestamps with timezone and locale', () => {
    expect(formatTimestamp('')).toBe('-')
    expect(formatTimestamp('invalid')).toBe('-')
    expect(formatTimestamp('2026-07-27T12:34:00Z', 'UTC', 'en-US')).toContain('07/27/2026')
  })

  it('formats long durations', () => {
    expect(formatDurationLong(42)).toBe('42s')
    expect(formatDurationLong(3600 + 120)).toBe('1h 2m')
    expect(formatDurationLong(2 * 86400 + 3 * 3600)).toBe('2d 3h')
  })
})
