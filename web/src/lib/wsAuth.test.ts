// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { buildWSProtocols, buildWSURL } from './wsAuth'

describe('buildWSProtocols', () => {
  it('always returns sentinel.v1 only', () => {
    expect(buildWSProtocols()).toEqual(['sentinel.v1'])
  })
})

describe('buildWSURL', () => {
  it('maps origin protocol to ws and preserves query parameters', () => {
    expect(buildWSURL('/ws/events')).toBe('ws://localhost:3000/ws/events')
    expect(buildWSURL('/ws/tmux', { session: 'dev', cols: '120' })).toBe(
      'ws://localhost:3000/ws/tmux?session=dev&cols=120',
    )
    expect(buildWSURL('/ws/logs', new URLSearchParams({ service: 'sentinel' }))).toBe(
      'ws://localhost:3000/ws/logs?service=sentinel',
    )
  })
})
