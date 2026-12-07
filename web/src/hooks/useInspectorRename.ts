import { useCallback, useState } from 'react'
import type { ConnectionState, PaneInfo, WindowInfo } from '@/types'
import type { ApiFunction } from './tmuxTypes'
import { sanitizeTmuxPaneTitle, sanitizeTmuxWindowName } from '@/lib/tmuxName'
import { isPendingSplitPaneID } from '@/lib/tmuxInspectorOptimistic'

type UseInspectorRenameOptions = {
  api: ApiFunction
  setWindows: React.Dispatch<React.SetStateAction<Array<WindowInfo>>>
  setPanes: React.Dispatch<React.SetStateAction<Array<PaneInfo>>>
  setInspectorError: React.Dispatch<React.SetStateAction<string>>
  setConnection: (state: ConnectionState, detail: string, session?: string) => void
  pushErrorToast: (title: string, message: string) => void
  pushSuccessToast: (title: string, message: string) => void
  refreshInspector: (
    target: string,
    params?: { background?: boolean; force?: boolean },
  ) => Promise<void>
}

export function useInspectorRename(options: UseInspectorRenameOptions) {
  const {
    api,
    setWindows,
    setPanes,
    setInspectorError,
    setConnection,
    pushErrorToast,
    pushSuccessToast,
    refreshInspector,
  } = options

  const [renameWindowDialogOpen, setRenameWindowDialogOpen] = useState(false)
  const [renameWindowTarget, setRenameWindowTarget] = useState<{
    session: string
    index: number
  } | null>(null)
  const [renameWindowValue, setRenameWindowValue] = useState('')
  const [renamePaneDialogOpen, setRenamePaneDialogOpen] = useState(false)
  const [renamePaneTarget, setRenamePaneTarget] = useState<{
    session: string
    paneID: string
  } | null>(null)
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
    async (session: string, index: number, newName: string) => {
      const active = session.trim()
      if (!active) {
        const msg = 'no active session'
        setConnection('error', msg)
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
          w.index === index ? { ...w, name: sanitized, displayName: sanitized } : w,
        ),
      )
      try {
        await api<void>(`/api/tmux/sessions/${encodeURIComponent(active)}/rename-window`, {
          method: 'POST',
          body: JSON.stringify({ index, name: sanitized }),
        })
        pushSuccessToast('Rename Window', `window #${index} -> "${sanitized}"`)
        void refreshInspector(active, { background: true })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'failed to rename window'
        setInspectorError(msg)
        pushErrorToast('Rename Window', msg)
        void refreshInspector(active, { background: true })
        throw new Error(msg)
      }
    },
    [
      api,
      pushErrorToast,
      pushSuccessToast,
      refreshInspector,
      setConnection,
      setInspectorError,
      setWindows,
    ],
  )

  const handleOpenRenameWindow = useCallback((windowInfo: WindowInfo) => {
    setRenameWindowTarget({
      session: windowInfo.session,
      index: windowInfo.index,
    })
    setRenameWindowValue(sanitizeTmuxWindowName(windowInfo.displayName))
    setRenameWindowDialogOpen(true)
  }, [])

  const handleSubmitRenameWindow = useCallback(async () => {
    const target = renameWindowTarget
    if (target === null) throw new Error('no window selected')
    await renameWindow(target.session, target.index, renameWindowValue)
    setRenameWindowTarget(null)
  }, [renameWindow, renameWindowTarget, renameWindowValue])

  const renamePane = useCallback(
    async (session: string, paneID: string, title: string) => {
      const active = session.trim()
      if (!active) {
        const msg = 'no active session'
        setConnection('error', msg)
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
          body: JSON.stringify({ paneId: paneID, title: sanitized }),
        })
        pushSuccessToast('Rename Pane', `pane ${paneID} renamed`)
        void refreshInspector(active, { background: true })
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'failed to rename pane'
        setInspectorError(msg)
        pushErrorToast('Rename Pane', msg)
        void refreshInspector(active, { background: true })
        throw new Error(msg)
      }
    },
    [
      api,
      pushErrorToast,
      pushSuccessToast,
      refreshInspector,
      setConnection,
      setInspectorError,
      setPanes,
    ],
  )

  const handleOpenRenamePane = useCallback((paneInfo: PaneInfo) => {
    const initialTitle = paneInfo.title.trim() !== '' ? paneInfo.title : paneInfo.paneId
    setRenamePaneTarget({
      session: paneInfo.session,
      paneID: paneInfo.paneId,
    })
    setRenamePaneValue(sanitizeTmuxPaneTitle(initialTitle))
    setRenamePaneDialogOpen(true)
  }, [])

  const handleSubmitRenamePane = useCallback(async () => {
    const target = renamePaneTarget
    if (target === null) throw new Error('no pane selected')
    await renamePane(target.session, target.paneID, renamePaneValue)
    setRenamePaneTarget(null)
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
