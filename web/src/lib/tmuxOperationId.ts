const viewId = crypto.getRandomValues(new Uint32Array(2)).join('')
let tmuxOperationSequence = 0
export function isLocalTmuxOperation(id?: string) {
  return Boolean(id?.endsWith(`-${viewId}`))
}

export function createTmuxOperationId(prefix: string): string {
  const normalizedPrefix = prefix.trim() || 'tmux-op'
  tmuxOperationSequence += 1
  return `${normalizedPrefix}-${Date.now()}-${tmuxOperationSequence}-${viewId}`
}
