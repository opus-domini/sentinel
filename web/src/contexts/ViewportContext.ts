import { createContext, useContext } from 'react'

export type ViewportCapabilities = {
  compactLayout: boolean
  touchCapable: boolean
  touchOptimized: boolean
}

export const ViewportContext = createContext<ViewportCapabilities | null>(null)

export function useViewport(): ViewportCapabilities {
  const context = useContext(ViewportContext)
  if (context === null) {
    throw new Error('useViewport must be used within ViewportContext.Provider')
  }
  return context
}
