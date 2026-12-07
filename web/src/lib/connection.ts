import type { ConnectionState } from '@/types'

export function connectionDotClass(state: ConnectionState): string {
  switch (state) {
    case 'connected':
      return 'bg-ok'
    case 'connecting':
      return 'bg-warning'
    case 'error':
      return 'bg-destructive'
    default:
      return 'bg-muted-foreground'
  }
}

export function connectionLabel(state: ConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Connected'
    case 'connecting':
      return 'Connecting'
    case 'disconnected':
      return 'Disconnected'
    case 'error':
      return 'Connection error'
  }
}
