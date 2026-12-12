import { createTmuxOperationId } from '@/lib/tmuxOperationId'
import { useCallback, useState } from 'react'
import type { PaneInfo, WindowInfo } from '@/types'
import type { ApiFunction } from './tmuxTypes'
import { sanitizeTmuxPaneTitle, sanitizeTmuxWindowName } from '@/lib/tmuxName'
import { isPendingSplitPaneID } from '@/lib/tmuxInspectorOptimistic'

type UseInspectorRenameOptions = {
  isCurrent: (target: string) => boolean
  api: ApiFunction
  setWindows: React.Dispatch<React.SetStateAction<Array<WindowInfo>>>
  setPanes: React.Dispatch<React.SetStateAction<Array<PaneInfo>>>
  setInspectorError: React.Dispatch<React.SetStateAction<string>>
  pushErrorToast: (title: string, message: string) => void
  pushSuccessToast: (title: string, message: string) => void
  refreshInspector: (
    target: string,
    params?: { background?: boolean; force?: boolean },
  ) => Promise<void>
}

export function useInspectorRename(options: UseInspectorRenameOptions) {
  const {
    isCurrent,
    api,
    setWindows,
    setPanes,
    setInspectorError,
    pushErrorToast,
    pushSuccessToast,
    refreshInspector,
  } = options

  const [renameWindowDialogOpen, setRenameWindowDialogOpen] = useState(false)
  const [renameWindowTarget, setRenameWindowTarget] = useState<WindowInfo | null>(null)
  const [renameWindowValue, setRenameWindowValue] = useState('')
  const [renamePaneDialogOpen, setRenamePaneDialogOpen] = useState(false)
  const [renamePaneTarget, setRenamePaneTarget] = useState<PaneInfo | null>(null)
  const [renamePaneValue, setRenamePaneValue] = useState('')

  const resetRenameDialogs = () => {
    setRenameWindowDialogOpen(false)
    setRenameWindowTarget(null)
    setRenameWindowValue('')
    setRenamePaneDialogOpen(false)
    setRenamePaneTarget(null)
    setRenamePaneValue('')
  }

  const renameWindow = useCallback(
    async ({ session, index, tmuxWindowId, sessionIdentity }: WindowInfo, newName: string) => {
      if (!tmuxWindowId || !sessionIdentity || !isCurrent(session)) return
      const active = session.trim()
      if (!active) {
        const msg = 'no active session'
        pushErrorToast('Rename Window', msg)
        throw new Error(msg)
      }
      const sanitized = sanitizeTmuxWindowName(newName).trim()
      if (!sanitized) {
        const msg = 'window name required'
        pushErrorToast('Rename Window', msg)
        throw new Error(msg)
      }
      setWindows((prev) =>
        prev.map((w) =>
          w.tmuxWindowId === tmuxWindowId && w.sessionIdentity === sessionIdentity
            ? { ...w, name: sanitized, displayName: sanitized }
            : w,
        ),
      )
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/rename-window`, {
          method: 'POST',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            tmuxWindowId,
            sessionIdentity,
            name: sanitized,
            operationId: createTmuxOperationId('rename-window'),
          }),
        })
        pushSuccessToast('Rename Window', `window #${index} -> "${sanitized}"`)
        if (!isCurrent(active)) return
        void refreshInspector(active, { background: true })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'failed to rename window'
        if (!isCurrent(active)) return
        setInspectorError(msg)
        pushErrorToast('Rename Window', msg)
        if (!isCurrent(active)) return
        void refreshInspector(active, { background: true })
        throw new Error(msg)
      }
    },
    [
      isCurrent,
      api,
      pushErrorToast,
      pushSuccessToast,
      refreshInspector,
      setInspectorError,
      setWindows,
    ],
  )

  const handleOpenRenameWindow = useCallback((windowInfo: WindowInfo) => {
    if (!windowInfo.tmuxWindowId || !windowInfo.sessionIdentity) return
    setRenameWindowTarget(windowInfo)
    setRenameWindowValue(sanitizeTmuxWindowName(windowInfo.displayName))
    setRenameWindowDialogOpen(true)
  }, [])

  const handleSubmitRenameWindow = useCallback(async () => {
    const target = renameWindowTarget
    if (target === null) throw new Error('no window selected')
    await renameWindow(target, renameWindowValue)
    setRenameWindowTarget((prev) => (prev === target ? null : prev))
  }, [renameWindow, renameWindowTarget, renameWindowValue])

  const renamePane = useCallback(
    async (pane: PaneInfo, title: string) => {
      const { session, paneId: paneID, sessionIdentity, tmuxWindowId } = pane
      const active = session.trim()
      if (!active) {
        const msg = 'no active session'
        pushErrorToast('Rename Pane', msg)
        throw new Error(msg)
      }
      if (isPendingSplitPaneID(paneID)) {
        const msg = 'wait for pane creation to finish'
        pushErrorToast('Rename Pane', msg)
        throw new Error(msg)
      }
      const sanitized = sanitizeTmuxPaneTitle(title).trim()
      if (!sanitized) {
        const msg = 'pane title required'
        pushErrorToast('Rename Pane', msg)
        throw new Error(msg)
      }
      setPanes((prev) => prev.map((p) => (p.paneId === paneID ? { ...p, title: sanitized } : p)))
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/rename-pane`, {
          method: 'POST',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            paneId: paneID,
            sessionIdentity,
            tmuxWindowId,
            title: sanitized,
            operationId: createTmuxOperationId('rename-pane'),
          }),
        })
        pushSuccessToast('Rename Pane', `pane ${paneID} renamed`)
        if (!isCurrent(active)) return
        void refreshInspector(active, { background: true })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'failed to rename pane'
        if (!isCurrent(active)) return
        setInspectorError(msg)
        pushErrorToast('Rename Pane', msg)
        if (!isCurrent(active)) return
        void refreshInspector(active, { background: true })
        throw new Error(msg)
      }
    },
    [
      isCurrent,
      api,
      pushErrorToast,
      pushSuccessToast,
      refreshInspector,
      setInspectorError,
      setPanes,
    ],
  )

  const handleOpenRenamePane = useCallback((paneInfo: PaneInfo) => {
    const initialTitle = paneInfo.title.trim() !== '' ? paneInfo.title : paneInfo.paneId
    setRenamePaneTarget(paneInfo)
    setRenamePaneValue(sanitizeTmuxPaneTitle(initialTitle))
    setRenamePaneDialogOpen(true)
  }, [])

  const handleSubmitRenamePane = useCallback(async () => {
    const target = renamePaneTarget
    if (target === null) throw new Error('no pane selected')
    await renamePane(target, renamePaneValue)
    setRenamePaneTarget((prev) => (prev === target ? null : prev))
  }, [renamePane, renamePaneTarget, renamePaneValue])

  return {
    renameWindowDialogOpen,
    renameWindowValue,
    renamePaneDialogOpen,
    renamePaneValue,
    resetRenameDialogs,
    handleOpenRenameWindow,
    handleSubmitRenameWindow,
    handleOpenRenamePane,
    handleSubmitRenamePane,
    setRenameWindowDialogOpen,
    setRenameWindowTarget,
    setRenameWindowValue,
    setRenamePaneDialogOpen,
    setRenamePaneTarget,
    setRenamePaneValue,
  }
}
