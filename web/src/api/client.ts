export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown

  constructor(message: string, status: number, code = '', details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export type ApiRequestFn = <T>(path: string, init?: RequestInit) => Promise<T>

export type ApiResponse<T> = {
  data: T
  response: Response
}

type ErrorEnvelope = {
  error?: {
    code?: unknown
    message?: unknown
    details?: unknown
  }
}

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  if (headers == null) return {}
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries())
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers)
  }
  return { ...headers }
}

export function extractApiError(
  payload: unknown,
  status: number,
  fallbackMessage?: string,
): ApiError {
  const errorObj =
    typeof payload === 'object' && payload !== null && 'error' in payload
      ? (payload as ErrorEnvelope).error
      : null

  const message =
    typeof errorObj?.message === 'string' && errorObj.message.trim() !== ''
      ? errorObj.message
      : (fallbackMessage ?? `HTTP ${status}`)
  const code = typeof errorObj?.code === 'string' ? errorObj.code.trim() : ''
  return new ApiError(message, status, code, errorObj?.details)
}

export function apiRawFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, init)
}

export async function apiRequestWithResponse<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...headersToRecord(init?.headers),
  }

  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers,
  })

  let payload: unknown = {}
  try {
    payload = await response.json()
  } catch {
    payload = {}
  }

  if (!response.ok) {
    throw extractApiError(payload, response.status)
  }

  const data =
    typeof payload === 'object' && payload !== null && 'data' in payload
      ? (payload as { data: T }).data
      : (payload as T)

  return { data, response }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const { data } = await apiRequestWithResponse<T>(path, init)
  return data
}
