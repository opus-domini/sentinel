import { Bot, HeartPulse, Plug } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'

import HealthReportSettingsPanel from './HealthReportSettingsPanel'
import {
  diffIntegrationsDraft,
  integrationsDraftFromSettings,
  integrationsErrorsFromAPI,
  integrationsPatchFromChanges,
  validateIntegrationsDraft,
} from './integrationsDraft'
import type {
  IntegrationsDraft,
  IntegrationsDraftErrors,
  IntegrationsDraftKey,
} from './integrationsDraft'
import MCPSettingsPanel from './MCPSettingsPanel'
import RestartPendingNotice from './RestartPendingNotice'
import type { SecretIntent } from './SecretSettingControl'
import {
  SettingsChangeList,
  SettingsDiscardDialog,
  SettingsLoadError,
  SettingsUnsavedBar,
  useSettingsUnsavedBlocker,
} from './SettingsEditorChrome'
import { SaveFeedback } from './SettingsField'
import SettingsGroup from './SettingsGroup'
import SettingsSectionHeader from './SettingsSectionHeader'
import { useMetaContext } from '@/contexts/MetaContext'
import { useToastContext } from '@/contexts/ToastContext'
import { useSettings } from '@/hooks/useSettings'
import { ApiError } from '@/api/client'

type EditorState = {
  base: IntegrationsDraft
  draft: IntegrationsDraft
}

type Feedback = {
  status: 'idle' | 'saving' | 'success' | 'error'
  message: string
}

const idleFeedback: Feedback = { status: 'idle', message: '' }

export default function IntegrationsSettings() {
  const { hostname } = useMetaContext()
  const { pushToast } = useToastContext()
  const settingsQuery = useSettings()
  const settings = settingsQuery.settings
  const integrations = settings?.integrations
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [editorSource, setEditorSource] = useState<typeof integrations>(undefined)
  const [errors, setErrors] = useState<IntegrationsDraftErrors>({})
  const [feedback, setFeedback] = useState<Feedback>(idleFeedback)

  if (integrations != null && integrations !== editorSource) {
    setEditorSource(integrations)
    const next = integrationsDraftFromSettings(integrations)
    setEditor((current) => {
      if (current == null) return { base: next, draft: next }
      const pending = diffIntegrationsDraft(current.base, current.draft, integrations)
      if (pending.length === 0) return { base: next, draft: next }
      const preserved = { ...next }
      for (const change of pending) {
        preserveDraftValue(preserved, current.draft, change.key)
      }
      return { base: next, draft: preserved }
    })
  }

  const changes = useMemo(
    () =>
      editor == null || integrations == null
        ? []
        : diffIntegrationsDraft(editor.base, editor.draft, integrations),
    [editor, integrations],
  )
  const dirty = changes.length > 0
  const blocker = useSettingsUnsavedBlocker(dirty)

  const updateDraft = useCallback(
    <Key extends keyof IntegrationsDraft>(key: Key, value: IntegrationsDraft[Key]) => {
      setEditor((current) =>
        current == null
          ? current
          : {
              ...current,
              draft: {
                ...current.draft,
                [key]: value,
              },
            },
      )
      setFeedback(idleFeedback)
    },
    [],
  )

  const updateWebhookIntent = useCallback((intent: SecretIntent) => {
    setEditor((current) =>
      current == null
        ? current
        : {
            ...current,
            draft: {
              ...current.draft,
              webhookIntent: intent,
              webhookValue: intent === 'replace' ? current.draft.webhookValue : '',
            },
          },
    )
    setErrors((current) => ({ ...current, webhook: undefined }))
    setFeedback(idleFeedback)
  }, [])

  const discard = useCallback(() => {
    setEditor((current) =>
      current == null ? current : { base: current.base, draft: current.base },
    )
    setErrors({})
    setFeedback({ status: 'success', message: 'Unsaved integration changes discarded.' })
  }, [])

  const save = useCallback(async () => {
    if (editor == null || integrations == null || changes.length === 0) return
    const nextErrors = validateIntegrationsDraft(editor.draft)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setFeedback({ status: 'error', message: 'Review the highlighted integration values.' })
      return
    }

    const includesSecret = changes.some((change) => change.key === 'webhook')
    const patch = integrationsPatchFromChanges(editor.draft, changes)
    setFeedback({ status: 'saving', message: 'Saving integration settings…' })
    if (includesSecret) {
      setEditor((current) =>
        current == null
          ? current
          : {
              ...current,
              draft: {
                ...current.draft,
                webhookIntent: 'keep',
                webhookValue: '',
              },
            },
      )
    }

    try {
      const snapshot = await settingsQuery.save(patch)
      const next = integrationsDraftFromSettings(snapshot.settings.integrations)
      setEditor({ base: next, draft: next })
      setErrors({})
      setFeedback({
        status: 'success',
        message: snapshot.settings.restart.required
          ? 'Integration settings saved. Review the restart requirement.'
          : 'Integration settings saved and applied.',
      })
      pushToast({
        level: 'success',
        title: 'Integration settings saved',
        message: 'Write-only values were accepted and removed from the browser form.',
      })
    } catch (error) {
      const fieldErrors = error instanceof ApiError ? integrationsErrorsFromAPI(error) : {}
      setErrors(fieldErrors)
      const conflict = error instanceof ApiError && error.code === 'CONFIG_CONFLICT'
      const message = conflict
        ? 'Settings changed elsewhere. Latest values were loaded; re-enter any replacement secret.'
        : includesSecret
          ? 'Integration settings were not saved. Re-enter any replacement secret.'
          : error instanceof Error
            ? error.message
            : 'Failed to save integration settings.'
      setFeedback({ status: 'error', message })
      pushToast({
        level: 'error',
        title: 'Integration settings not saved',
        message: 'Review the form and retry. Replacement secrets were discarded from the browser.',
      })
    }
  }, [changes, editor, integrations, pushToast, settingsQuery])

  if (settingsQuery.isLoading && (integrations == null || editor == null)) {
    return (
      <div className="grid gap-4" aria-label="Loading integration settings">
        <div className="h-12 animate-pulse rounded-lg bg-surface-overlay" />
        <div className="h-48 animate-pulse rounded-lg bg-surface-overlay" />
        <div className="h-48 animate-pulse rounded-lg bg-surface-overlay" />
      </div>
    )
  }

  if (integrations == null || editor == null || settings == null) {
    const loadError =
      settingsQuery.error instanceof Error
        ? settingsQuery.error.message
        : 'Failed to load integration settings'
    return <SettingsLoadError message={loadError} onRetry={() => void settingsQuery.refetch()} />
  }

  const scheduleChanged = editor.base.schedule !== editor.draft.schedule

  return (
    <div className="grid gap-4">
      <SettingsSectionHeader
        title="Integrations"
        description="Connect trusted tools and scheduled delivery without returning credentials to the browser."
        icon={<Plug className="size-4" aria-hidden="true" />}
      />
      <SaveFeedback status={feedback.status} message={feedback.message} />
      <RestartPendingNotice
        revision={settings.revision}
        restart={settings.restart}
        deployment={settings.deployment}
        onRestartComplete={() => setFeedback(idleFeedback)}
      />

      <SettingsGroup
        title="MCP"
        description="Control trusted agent access and its shared write-only credential."
        icon={<Bot className="size-4" aria-hidden="true" />}
      >
        <MCPSettingsPanel
          hostname={hostname}
          settings={integrations.mcp}
          enabled={editor.draft.mcpEnabled}
          saving={settingsQuery.isSaving}
          onEnabledChange={(enabled) => updateDraft('mcpEnabled', enabled)}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Health report"
        description="Schedule concise host health delivery to one write-only webhook."
        icon={<HeartPulse className="size-4" aria-hidden="true" />}
      >
        <HealthReportSettingsPanel
          settings={integrations.healthReport}
          schedule={editor.draft.schedule}
          scheduleChanged={scheduleChanged}
          webhookIntent={editor.draft.webhookIntent}
          webhookValue={editor.draft.webhookValue}
          scheduleError={errors.schedule}
          webhookError={errors.webhook}
          onScheduleChange={(value) => {
            updateDraft('schedule', value)
            setErrors((current) => ({ ...current, schedule: undefined }))
          }}
          onWebhookIntentChange={updateWebhookIntent}
          onWebhookValueChange={(value) => {
            updateDraft('webhookValue', value)
            setErrors((current) => ({ ...current, webhook: undefined }))
          }}
        />
      </SettingsGroup>

      {dirty && (
        <SettingsUnsavedBar
          title={`${changes.length} unsaved ${changes.length === 1 ? 'change' : 'changes'}`}
          details={<SettingsChangeList changes={changes} />}
          saving={settingsQuery.isSaving}
          saveLabel={settingsQuery.isSaving ? 'Saving…' : 'Save changes'}
          onDiscard={discard}
          onSave={() => void save()}
        />
      )}

      <SettingsDiscardDialog
        blocker={blocker}
        title="Discard integration changes?"
        description="Unsaved values will be removed. Replacement secrets cannot be recovered from the browser."
        onDiscard={discard}
      />
    </div>
  )
}

function preserveDraftValue(
  target: IntegrationsDraft,
  source: IntegrationsDraft,
  key: IntegrationsDraftKey,
) {
  switch (key) {
    case 'mcpEnabled':
      target.mcpEnabled = source.mcpEnabled
      break
    case 'schedule':
      target.schedule = source.schedule
      break
    case 'webhook':
      target.webhookIntent = source.webhookIntent
      target.webhookValue = source.webhookValue
      break
  }
}
