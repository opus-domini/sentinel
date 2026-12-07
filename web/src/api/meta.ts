import { apiRawFetch, apiRequest } from './client'
import type { ConnectionIssue } from '@/types'

export type SentinelMeta = {
  tokenRequired: boolean
  defaultCwd: string
  version: string
  timezone: string
  locale: string
  hostname: string
  processUser: string
  userSwitchMethod: string
  isRoot: boolean
  canSwitchUser: boolean
  allowedUsers: Array<string>
  unauthorized: boolean
}

type MetaResponse = {
  tokenRequired?: boolean
  defaultCwd?: string
  version?: string
  timezone?: string
  locale?: string
  hostname?: string
  processUser?: string
  userSwitchMethod?: string
  isRoot?: boolean
  canSwitchUser?: boolean
  allowedUsers?: Array<string>
}

export async function fetchSentinelMeta(signal?: AbortSignal): Promise<SentinelMeta> {
  const response = await apiRawFetch('/api/meta', {
    signal,
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  })
  if (response.status === 401) {
    return {
      tokenRequired: true,
      defaultCwd: '',
      version: 'dev',
      timezone: 'UTC',
      locale: '',
      hostname: '',
      processUser: '',
      userSwitchMethod: '',
      isRoot: false,
      canSwitchUser: false,
      allowedUsers: [],
      unauthorized: true,
    }
  }
  if (!response.ok) {
    throw new Error(`meta fetch failed: HTTP ${response.status}`)
  }

  const payload = (await response.json()) as { data?: MetaResponse }
  return {
    tokenRequired: Boolean(payload.data?.tokenRequired),
    defaultCwd: (payload.data?.defaultCwd ?? '').trim(),
    version: (payload.data?.version ?? 'dev').trim() || 'dev',
    timezone: (payload.data?.timezone ?? 'UTC').trim() || 'UTC',
    locale: (payload.data?.locale ?? '').trim(),
    hostname: (payload.data?.hostname ?? '').trim(),
    processUser: (payload.data?.processUser ?? '').trim(),
    userSwitchMethod: (payload.data?.userSwitchMethod ?? '').trim(),
    isRoot: Boolean(payload.data?.isRoot),
    canSwitchUser: Boolean(payload.data?.canSwitchUser),
    allowedUsers: Array.isArray(payload.data?.allowedUsers)
      ? payload.data.allowedUsers.filter(
          (item: unknown): item is string => typeof item === 'string',
        )
      : [],
    unauthorized: false,
  }
}

type ConnectionErrorPayload = {
  error?: {
    code?: unknown
    message?: unknown
    details?: {
      configPath?: unknown
      configuration?: unknown
    }
  }
}

function issueTitle(code: string): string {
  switch (code) {
    case 'UNTRUSTED_PROXY':
      return 'HTTPS proxy is not trusted'
    case 'ORIGIN_DENIED':
      return 'Browser origin is not allowed'
    case 'UNAUTHORIZED':
      return 'Authentication expired'
    default:
      return 'Connection check failed'
  }
}

async function responseIssue(response: Response): Promise<ConnectionIssue> {
  let payload: ConnectionErrorPayload = {}
  try {
    payload = (await response.json()) as ConnectionErrorPayload
  } catch {
    // The HTTP status below still provides a useful deterministic failure.
  }

  const code =
    typeof payload.error?.code === 'string' && payload.error.code.trim() !== ''
      ? payload.error.code.trim()
      : `HTTP_${response.status}`
  const message =
    typeof payload.error?.message === 'string' && payload.error.message.trim() !== ''
      ? payload.error.message.trim()
      : `Sentinel rejected the connection check with HTTP ${response.status}.`
  const configPath =
    typeof payload.error?.details?.configPath === 'string'
      ? payload.error.details.configPath.trim()
      : ''
  const configuration =
    typeof payload.error?.details?.configuration === 'string'
      ? payload.error.details.configuration.trim()
      : ''

  return {
    code,
    title: issueTitle(code),
    message,
    configPath,
    configuration,
  }
}

export type ConnectionCheckResult =
  | { ok: true }
  | { ok: false; status: number; issue: ConnectionIssue }

export async function checkConnection(signal?: AbortSignal): Promise<ConnectionCheckResult> {
  const response = await apiRawFetch('/api/connection/check', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (response.ok) {
    return { ok: true }
  }
  return {
    ok: false,
    status: response.status,
    issue: await responseIssue(response),
  }
}

type DirectorySuggestionsResponse = {
  dirs?: Array<string>
}

function normalizeDirs(rawDirs: unknown): Array<string> {
  return Array.isArray(rawDirs)
    ? rawDirs.filter((item): item is string => typeof item === 'string')
    : []
}

export async function suggestDirectories(
  prefix: string,
  limit: number,
  signal?: AbortSignal,
): Promise<Array<string>> {
  const data = await apiRequest<DirectorySuggestionsResponse>(
    `/api/fs/dirs?prefix=${encodeURIComponent(prefix)}&limit=${limit}`,
    {
      signal,
      headers: { Accept: 'application/json' },
    },
  )
  return normalizeDirs(data.dirs)
}

export async function fetchFrequentDirectories(
  limit = 5,
  signal?: AbortSignal,
): Promise<Array<string>> {
  const data = await apiRequest<DirectorySuggestionsResponse>(
    `/api/tmux/frequent-dirs?limit=${limit}`,
    {
      signal,
      headers: { Accept: 'application/json' },
    },
  )
  return normalizeDirs(data.dirs)
}
