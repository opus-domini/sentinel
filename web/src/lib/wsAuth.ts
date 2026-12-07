export function buildWSProtocols(): Array<string> {
  return ['sentinel.v1']
}

export function buildWSURL(
  path: string,
  params?: Record<string, string> | URLSearchParams,
): string {
  const wsURL = new URL(path, window.location.origin)
  wsURL.protocol = wsURL.protocol === 'https:' ? 'wss:' : 'ws:'
  if (params instanceof URLSearchParams) {
    params.forEach((value, key) => {
      wsURL.searchParams.set(key, value)
    })
  } else if (params) {
    for (const [key, value] of Object.entries(params)) {
      wsURL.searchParams.set(key, value)
    }
  }
  return wsURL.toString()
}
