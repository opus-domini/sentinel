import { createContext, useContext } from 'react'

export type ToastLevel = 'success' | 'error' | 'info'

export type ToastMessage = {
  id: number
  level: ToastLevel
  title: string
  message: string
}

export type EnqueueToast = {
  level: ToastLevel
  title: string
  message: string
  ttlMs?: number
}

type ToastContextValue = {
  toasts: Array<ToastMessage>
  pushToast: (toast: EnqueueToast) => void
  dismissToast: (id: number) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToastContext(): ToastContextValue {
  const value = useContext(ToastContext)
  if (!value) {
    throw new Error('useToastContext must be used within a ToastContext.Provider')
  }
  return value
}
