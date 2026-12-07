import { useCallback } from 'react'
import type { ReactNode } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { Save, Undo2 } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type SettingsChangeSummary = {
  key: string
  configKey: string
  before: string
  after: string
}

export function useSettingsUnsavedBlocker(dirty: boolean) {
  const shouldBlock = useCallback(
    ({ current, next }: { current: { pathname: string }; next: { pathname: string } }) =>
      dirty && current.pathname !== next.pathname,
    [dirty],
  )
  return useBlocker({
    shouldBlockFn: shouldBlock,
    enableBeforeUnload: dirty,
    withResolver: true,
  })
}

export function SettingsChangeList({ changes }: { changes: ReadonlyArray<SettingsChangeSummary> }) {
  return (
    <ul className="mt-1.5 grid gap-1 text-[9px] text-muted-foreground">
      {changes.map((change) => (
        <li key={change.key} className="min-w-0 break-words">
          <span className="font-mono text-secondary-foreground">{change.configKey}</span>
          {' · '}
          {change.before} → {change.after}
        </li>
      ))}
    </ul>
  )
}

export function SettingsUnsavedBar({
  title,
  details,
  tone = 'primary',
  saving,
  saveLabel,
  onDiscard,
  onSave,
}: {
  title: string
  details: ReactNode
  tone?: 'primary' | 'warning'
  saving: boolean
  saveLabel: string
  onDiscard: () => void
  onSave: () => void
}) {
  return (
    <aside
      aria-label="Unsaved settings"
      className={cn(
        'sticky bottom-2 z-20 grid gap-3 rounded-xl border bg-surface-overlay/95 p-3 shadow-[0_14px_45px_rgba(0,0,0,0.42)] backdrop-blur sm:grid-cols-[minmax(0,1fr)_auto]',
        tone === 'warning' ? 'border-warning/40' : 'border-primary/35',
      )}
    >
      <div className="min-w-0">
        <p
          className={cn(
            'text-[11px] font-medium',
            tone === 'warning' ? 'text-warning-foreground' : 'text-primary-text-bright',
          )}
        >
          {title}
        </p>
        {details}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:self-end">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full sm:w-auto"
          onClick={onDiscard}
          disabled={saving}
        >
          <Undo2 className="size-3.5" aria-hidden="true" />
          Discard
        </Button>
        <Button
          type="button"
          className="min-h-11 w-full sm:w-auto"
          onClick={onSave}
          disabled={saving}
        >
          <Save className="size-3.5" aria-hidden="true" />
          {saveLabel}
        </Button>
      </div>
    </aside>
  )
}

export function SettingsDiscardDialog({
  blocker,
  title,
  description,
  onDiscard,
}: {
  blocker: ReturnType<typeof useSettingsUnsavedBlocker>
  title: string
  description: string
  onDiscard: () => void
}) {
  return (
    <AlertDialog open={blocker.status === 'blocked'}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="min-h-11"
            onClick={() => {
              if (blocker.status === 'blocked') blocker.reset()
            }}
          >
            Stay
          </AlertDialogCancel>
          <AlertDialogAction
            className="min-h-11"
            onClick={() => {
              onDiscard()
              if (blocker.status === 'blocked') blocker.proceed()
            }}
          >
            Discard and leave
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function SettingsLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="grid gap-3 rounded-lg border border-destructive/45 bg-destructive/10 p-4"
    >
      <p className="text-[11px] text-destructive-foreground">{message}</p>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full sm:w-fit"
        onClick={onRetry}
      >
        Retry
      </Button>
    </div>
  )
}
