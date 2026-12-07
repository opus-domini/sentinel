import { createContext, useContext } from 'react'
import type { ConnectionState } from '@/types'

export type OpsEventsSubscriber = (message: unknown) => void

export type OpsEventsSubscriptionLifecycle = {
  onOpen?: () => void
  onClose?: () => void
  onReconnectScheduled?: () => void
}

export type OpsEventsContextValue = {
  connectionState: ConnectionState
  subscribe: (
    handler: OpsEventsSubscriber,
    lifecycle?: OpsEventsSubscriptionLifecycle,
  ) => () => void
  send: (payload: Record<string, unknown>) => boolean
  isOpen: () => boolean
  forceReconnect: () => void
}

export const OpsEventsContext = createContext<OpsEventsContextValue | null>(null)

export function useOpsEventsContext(): OpsEventsContextValue {
  const value = useContext(OpsEventsContext)
  if (!value) {
    throw new Error('useOpsEventsContext must be used within an OpsEventsContext.Provider')
  }
  return value
}
