import type { ClientRect } from '@dnd-kit/core'
import type { Transform } from '@dnd-kit/utilities'

function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    return 0
  }
  return Math.min(Math.max(value, min), max)
}

export function clampHorizontalDragTransform(
  transform: Transform,
  draggingNodeRect: ClientRect | null,
  scrollableAncestors: Array<Element>,
  matchContainer: (element: Element) => boolean,
): Transform {
  const container = scrollableAncestors.find(matchContainer)
  const containerRect = container instanceof HTMLElement ? container.getBoundingClientRect() : null

  if (draggingNodeRect === null || containerRect === null) {
    return {
      ...transform,
      y: 0,
    }
  }

  const minX = containerRect.left - draggingNodeRect.left
  const maxX = containerRect.right - draggingNodeRect.right

  return {
    ...transform,
    x: clamp(transform.x, minX, maxX),
    y: 0,
  }
}
