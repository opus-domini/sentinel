import type { OpsRunbook, RunbookParameterType } from '@/types'
import { randomId } from '@/lib/utils'

export type RunbookParameterDraft = {
  key: string
  name: string
  label: string
  type: RunbookParameterType
  default: string
  required: boolean
  options: string
}

export type RunbookStepDraft = {
  key: string
  type: 'run' | 'script' | 'approval'
  title: string
  command: string
  script: string
  description: string
  continueOnError: boolean
  timeout: string
  retries: string
  retryDelay: string
}

export type RunbookDraft = {
  id: string | null
  name: string
  description: string
  enabled: boolean
  webhookURL: string
  targetService: string
  parameters: Array<RunbookParameterDraft>
  steps: Array<RunbookStepDraft>
}

export type ScheduleDraft = {
  name: string
  scheduleType: 'cron' | 'once'
  cronExpr: string
  timezone: string
  runAt: string
  enabled: boolean
}

export function createBlankStep(): RunbookStepDraft {
  return {
    key: randomId(),
    type: 'run',
    title: '',
    command: '',
    script: '',
    description: '',
    continueOnError: false,
    timeout: '',
    retries: '',
    retryDelay: '',
  }
}

export function createBlankParameter(): RunbookParameterDraft {
  return {
    key: randomId(),
    name: '',
    label: '',
    type: 'string',
    default: '',
    required: false,
    options: '',
  }
}

export function createBlankDraft(): RunbookDraft {
  return {
    id: null,
    name: '',
    description: '',
    enabled: true,
    webhookURL: '',
    targetService: '',
    parameters: [],
    steps: [createBlankStep()],
  }
}

export function runbookToDraft(runbook: OpsRunbook): RunbookDraft {
  return {
    id: runbook.id,
    name: runbook.name,
    description: runbook.description,
    enabled: runbook.enabled,
    webhookURL: runbook.webhookURL ?? '',
    targetService: runbook.targetService ?? '',
    parameters: (runbook.parameters ?? []).map((p): RunbookParameterDraft => ({
      key: randomId(),
      name: p.name,
      label: p.label,
      type: p.type,
      default: p.default ?? '',
      required: p.required,
      options: p.options?.join(', ') ?? '',
    })),
    steps: runbook.steps.map((step): RunbookStepDraft => {
      // Backward compat: treat old 'check' and 'command' as 'run'
      let type: RunbookStepDraft['type'] = step.type
      if ((type as string) === 'check' || (type as string) === 'command') {
        type = 'run'
      }
      if ((type as string) === 'manual') {
        type = 'approval'
      }
      return {
        key: randomId(),
        type,
        title: step.title,
        command: step.command ?? '',
        script: step.script ?? '',
        description: step.description ?? '',
        continueOnError: step.continueOnError ?? false,
        timeout: step.timeout != null ? String(step.timeout) : '',
        retries: step.retries != null ? String(step.retries) : '',
        retryDelay: step.retryDelay != null ? String(step.retryDelay) : '',
      }
    }),
  }
}

export function validateRunbookDraft(draft: RunbookDraft): Record<string, string> {
  const errors: Record<string, string> = {}
  if (draft.name.trim() === '') {
    errors.name = 'Name is required'
  }
  const trimmedURL = draft.webhookURL.trim()
  if (trimmedURL !== '') {
    try {
      const u = new URL(trimmedURL)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        errors.webhookURL = 'Must use http or https'
      }
    } catch {
      errors.webhookURL = 'Invalid URL'
    }
  }
  draft.parameters.forEach((param, i) => {
    if (param.name.trim() === '') {
      errors[`param.${i}.name`] = 'Name is required'
    }
    if (
      param.type === 'select' &&
      param.options
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean).length === 0
    ) {
      errors[`param.${i}.options`] = 'At least one option is required'
    }
  })
  if (draft.steps.length === 0) {
    errors.steps = 'At least one step is required'
  }
  draft.steps.forEach((step, i) => {
    if (step.title.trim() === '') {
      errors[`step.${i}.title`] = 'Title is required'
    }
    if (step.type === 'run' && step.command.trim() === '') {
      errors[`step.${i}.command`] = 'Command is required'
    }
    if (step.type === 'script' && step.script.trim() === '') {
      errors[`step.${i}.script`] = 'Script is required'
    }
    if (step.type === 'approval' && step.description.trim() === '') {
      errors[`step.${i}.description`] = 'Description is required'
    }
  })
  return errors
}

export function runbookDraftToPayload(draft: RunbookDraft) {
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    enabled: draft.enabled,
    webhookURL: draft.webhookURL.trim(),
    targetService: draft.targetService.trim(),
    parameters: draft.parameters.map((p) => {
      const param: Record<string, unknown> = {
        name: p.name.trim(),
        label: p.label.trim(),
        type: p.type,
        default: p.default,
        required: p.required,
      }
      if (p.type === 'select') {
        param.options = p.options
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      }
      return param
    }),
    steps: draft.steps.map((step) => {
      const base: Record<string, unknown> = {
        type: step.type,
        title: step.title.trim(),
      }
      if (step.type === 'run') base.command = step.command.trim()
      if (step.type === 'script') base.script = step.script.trim()
      if (step.type === 'approval' && step.description.trim() !== '')
        base.description = step.description.trim()
      if (step.continueOnError) base.continueOnError = true
      const timeout = Number(step.timeout)
      if (timeout > 0) base.timeout = timeout
      const retries = Number(step.retries)
      if (retries > 0) base.retries = retries
      const retryDelay = Number(step.retryDelay)
      if (retries > 0 && retryDelay > 0) base.retryDelay = retryDelay
      return base
    }),
  }
}
