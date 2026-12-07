import { createContext, useContext } from 'react'
import type { ConnectionIssue } from '@/types'

export type { ConnectionIssue }

export type ConnectionHealth = {
  ready: boolean
  checking: boolean
  issue: ConnectionIssue | null
  retry: () => void
}

const defaultConnectionHealth: ConnectionHealth = {
  ready: true,
  checking: false,
  issue: null,
  retry: () => undefined,
}

export const ConnectionHealthContext = createContext<ConnectionHealth>(defaultConnectionHealth)

export function useConnectionHealth(): ConnectionHealth {
  return useContext(ConnectionHealthContext)
}
