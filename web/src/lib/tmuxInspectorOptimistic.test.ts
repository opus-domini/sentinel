import { describe, expect, it } from 'vitest'

import {
  addPendingWindowCreate,
  buildPendingSplitPaneID,
  clearPendingWindowCreatesForSession,
  clearPendingWindowPaneFloor,
  clearPendingWindowPaneFloorsForSession,
  isPendingSplitPaneID,
  mergePendingInspectorSnapshot,
  removePendingWindowCreate,
  setPendingWindowPaneFloor,
} from './tmuxInspectorOptimistic'
import type { PaneInfo, WindowInfo } from '@/types'

function buildWindow(session: string, index: number, panes: number): WindowInfo {
  return {
    session,
    index,
    name: `w-${index}`,
    displayName: `w-${index}`,
    active: false,
    panes,
    unreadPanes: 0,
    hasUnread: false,
    rev: 1,
  }
}

function buildPane(
  session: string,
  windowIndex: number,
  paneIndex: number,
  paneId: string,
): PaneInfo {
  return {
    session,
    windowIndex,
    paneIndex,
    paneId,
    title: paneId,
    active: false,
    tty: '',
    hasUnread: false,
    revision: 1,
    seenRevision: 1,
  }
}

describe('pending optimistic inspector maps', () => {
  it('tracks window creation per session', () => {
    const pendingCreates = new Map<string, Set<number>>()
    const pendingFloors = new Map<string, Map<number, number>>()

    addPendingWindowCreate(pendingCreates, 'alpha', 2)
    addPendingWindowCreate(pendingCreates, 'alpha', 3)
    setPendingWindowPaneFloor(pendingFloors, 'alpha', 1, 3)
    setPendingWindowPaneFloor(pendingFloors, 'alpha', 1, 2)

    expect(Array.from(pendingCreates.get('alpha') ?? [])).toEqual([2, 3])
    expect(pendingFloors.get('alpha')?.get(1)).toBe(3)

    removePendingWindowCreate(pendingCreates, 'alpha', 2)
    clearPendingWindowPaneFloor(pendingFloors, 'alpha', 1)

    expect(Array.from(pendingCreates.get('alpha') ?? [])).toEqual([3])
    expect(pendingFloors.has('alpha')).toBe(false)

    clearPendingWindowCreatesForSession(pendingCreates, 'alpha')
    clearPendingWindowPaneFloorsForSession(pendingFloors, 'alpha')

    expect(pendingCreates.has('alpha')).toBe(false)
    expect(pendingFloors.has('alpha')).toBe(false)
  })
})

describe('pending split pane ids', () => {
  it('builds deterministic ids and detects pending panes', () => {
    const first = buildPendingSplitPaneID('alpha', 1, 2)
    const second = buildPendingSplitPaneID('alpha', 1, 2)
    const other = buildPendingSplitPaneID('alpha', 1, 3)
    expect(first).toBe(second)
    expect(first).not.toBe(other)
    expect(isPendingSplitPaneID(first)).toBe(true)
    expect(isPendingSplitPaneID('%1')).toBe(false)
  })
})

describe('mergePendingInspectorSnapshot', () => {
  it('keeps pending-created window visible and confirms it when backend catches up', () => {
    const pendingCreates = new Map<string, Set<number>>([['alpha', new Set([2])]])
    const options = {
      pendingWindowCreates: pendingCreates,
      pendingWindowPaneFloors: new Map<string, Map<number, number>>(),
    }

    const initial = mergePendingInspectorSnapshot(
      'alpha',
      [buildWindow('alpha', 0, 1)],
      [buildPane('alpha', 0, 0, '%1')],
      options,
    )
    expect(initial.windows.map((item) => item.index)).toEqual([0, 2])
    expect(initial.confirmedWindowCreates).toEqual([])

    const confirmed = mergePendingInspectorSnapshot(
      'alpha',
      [buildWindow('alpha', 0, 1), buildWindow('alpha', 2, 1)],
      [buildPane('alpha', 0, 0, '%1'), buildPane('alpha', 2, 0, '%9')],
      options,
    )
    expect(confirmed.windows.map((item) => item.index)).toEqual([0, 2])
    expect(confirmed.confirmedWindowCreates).toEqual([2])
  })

  it('preserves split-pane optimistic floor until backend reaches expected count', () => {
    const options = {
      pendingWindowCreates: new Map<string, Set<number>>(),
      pendingWindowPaneFloors: new Map<string, Map<number, number>>([['alpha', new Map([[0, 3]])]]),
    }

    const stale = mergePendingInspectorSnapshot(
      'alpha',
      [buildWindow('alpha', 0, 2)],
      [buildPane('alpha', 0, 0, '%1'), buildPane('alpha', 0, 1, '%2')],
      options,
    )
    expect(stale.windows[0]?.panes).toBe(3)
    expect(stale.panes.map((item) => item.paneId)).toEqual([
      '%1',
      '%2',
      buildPendingSplitPaneID('alpha', 0, 2),
    ])
    expect(
      stale.panes.find((item) => item.paneId === buildPendingSplitPaneID('alpha', 0, 2))?.title,
    ).toBe('new')
    expect(stale.confirmedWindowPaneFloors).toEqual([])

    const stillPendingWithOptimisticPane = mergePendingInspectorSnapshot(
      'alpha',
      [buildWindow('alpha', 0, 3)],
      [
        buildPane('alpha', 0, 0, '%1'),
        buildPane('alpha', 0, 1, '%2'),
        buildPane('alpha', 0, 2, buildPendingSplitPaneID('alpha', 0, 2)),
      ],
      options,
    )
    expect(stillPendingWithOptimisticPane.confirmedWindowPaneFloors).toEqual([])

    const converged = mergePendingInspectorSnapshot(
      'alpha',
      [buildWindow('alpha', 0, 3)],
      [
        buildPane('alpha', 0, 0, '%1'),
        buildPane('alpha', 0, 1, '%2'),
        buildPane('alpha', 0, 2, '%3'),
      ],
      options,
    )
    expect(converged.windows[0]?.panes).toBe(3)
    expect(converged.confirmedWindowPaneFloors).toEqual([0])
  })

  it('does not treat unrelated growth as confirmation of a pending create', () => {
    const options = {
      pendingWindowCreates: new Map<string, Set<number>>([['alpha', new Set([3])]]),
      pendingWindowPaneFloors: new Map<string, Map<number, number>>(),
    }

    const merged = mergePendingInspectorSnapshot(
      'alpha',
      [buildWindow('alpha', 0, 1), buildWindow('alpha', 1, 1), buildWindow('alpha', 2, 1)],
      [
        buildPane('alpha', 0, 0, '%1'),
        buildPane('alpha', 1, 0, '%2'),
        buildPane('alpha', 2, 0, '%3'),
      ],
      options,
    )

    expect(merged.windows.map((item) => item.index)).toEqual([0, 1, 2, 3])
    expect(merged.confirmedWindowCreates).toEqual([])
  })
})
