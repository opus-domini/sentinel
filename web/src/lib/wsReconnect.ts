export interface ReconnectState {
  delay: number
  reset: () => void
  next: () => number
}

export interface ReconnectOptions {
  minDelay?: number
  maxDelay?: number
  growth?: number
  jitterMax?: number
}

const DEFAULT_MIN_DELAY = 1_200
const DEFAULT_MAX_DELAY = 30_000
const DEFAULT_GROWTH = 1.7

export function createReconnect(options?: ReconnectOptions): ReconnectState {
  const minDelay = options?.minDelay ?? DEFAULT_MIN_DELAY
  const maxDelay = options?.maxDelay ?? DEFAULT_MAX_DELAY
  const growth = options?.growth ?? DEFAULT_GROWTH
  const jitterMax = options?.jitterMax ?? 0
  let delay = minDelay
  return {
    get delay() {
      return delay
    },
    reset() {
      delay = minDelay
    },
    next() {
      const jitter = jitterMax > 0 ? Math.floor(Math.random() * jitterMax) : 0
      const current = delay + jitter
      delay = Math.min(delay * growth, maxDelay)
      return current
    },
  }
}
