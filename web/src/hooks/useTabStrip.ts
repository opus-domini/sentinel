import { useCallback } from 'react'

// A new ref is attached only when selection/order changes or the strip mounts.
// Activity and title changes must leave a manually scrolled strip alone.
export function useTabStrip(active: string | number | null, order: string) {
  return useCallback(
    (strip: HTMLDivElement | null) => {
      if (!strip) return
      const reveal = () => {
        if (active === null || !order) return
        const child = strip.querySelector<HTMLElement>('[data-active-tab="true"]')
        if (!child) return
        const bounds = strip.getBoundingClientRect()
        const target = child.getBoundingClientRect()
        if (target.left < bounds.left) strip.scrollLeft += target.left - bounds.left
        else if (target.right > bounds.right) strip.scrollLeft += target.right - bounds.right
      }
      reveal()
      let width = strip.clientWidth
      const observer =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              if (width === strip.clientWidth) return
              width = strip.clientWidth
              reveal()
            })
      observer?.observe(strip)
      const wheel = (event: WheelEvent) => {
        if (event.ctrlKey || event.metaKey || strip.scrollWidth <= strip.clientWidth) return
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
        if (!delta) return
        event.preventDefault()
        strip.scrollLeft += delta
      }
      strip.addEventListener('wheel', wheel, { passive: false })
      return () => {
        observer?.disconnect()
        strip.removeEventListener('wheel', wheel)
      }
    },
    [active, order],
  )
}
