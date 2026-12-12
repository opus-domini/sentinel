import { ClipboardAddon } from '@xterm/addon-clipboard'
import { FitAddon } from '@xterm/addon-fit'
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import type { ConnectionState } from '@/types'
import type { ReconnectState } from '@/lib/wsReconnect'
import type { TerminalInput, TerminalModifiers } from '@/lib/terminalInput'
import type { TouchTerminalSelectionController } from '@/lib/touchTerminalSelection'
import { createWebClipboardProvider, writeClipboardText } from '@/lib/clipboardProvider'
import { attachTouchWheelBridge } from '@/lib/touchWheelBridge'
import { getTerminalTheme } from '@/lib/terminalThemes'
import { createReconnect } from '@/lib/wsReconnect'

export const MIN_FONT_SIZE = 8
export const MAX_FONT_SIZE = 24
export const FONT_SIZE_KEY = 'sentinel_font_size'
export const TERMINAL_LEFT_GUTTER_PX = 8
export const SOCKET_HANDSHAKE_TIMEOUT_MS = 7_000
export const TERMINAL_MIN_CONTRAST_RATIO = 4.5
export const TERMINAL_WRITE_BATCH_MAX_BYTES = 1_048_576
export const TERMINAL_WRITE_FLUSH_FALLBACK_MS = 50
export const TERMINAL_WRITE_IN_FLIGHT_TIMEOUT_MS = 5_000
export const TERMINAL_WRITE_QUEUE_MAX_BYTES = 16 * 1_048_576
// internal/ws caps an inbound frame payload at 64 KiB and closes the socket on
// anything larger, so a paste is sliced below that instead of taking the tmux
// attach down with it.
export const TERMINAL_INPUT_FRAME_MAX_BYTES = 32 * 1024
export const SELECTION_CLIPBOARD_DEBOUNCE_MS = 120
export const TERMINAL_FONT_FAMILY = [
  'JetBrains Mono Variable',
  'JetBrains Mono',
  'Symbols Nerd Font Mono',
  'Symbols Nerd Font',
  'Noto Color Emoji',
  'Apple Color Emoji',
  'Segoe UI Emoji',
  'SF Mono',
  'monospace',
].join(', ')

export type Disposable = { dispose: () => void }

export type SessionRuntime = {
  session: string
  terminal: Terminal
  fitAddon: FitAddon
  encoder: TextEncoder
  socket: WebSocket | null
  generation: number
  manualCloseReason: string | null
  connectionState: ConnectionState
  statusDetail: string
  cols: number
  rows: number
  lastSentCols: number
  lastSentRows: number
  isComposing: boolean
  onDataDispose: Disposable
  modifiedInputDispose: Disposable
  onResizeDispose: Disposable
  onSelectionDispose: Disposable
  contextMenuDispose: Disposable
  touchWheelDispose: Disposable
  touchSelectionDispose: TouchTerminalSelectionController
  hostResizeObserver: ResizeObserver | null
  hostResizeRafId: number | null
  reconnect: ReconnectState
  reconnectTimer: number | null
  handshakeTimer: number | null
  writeQueue: Array<Uint8Array>
  writeQueueBytes: number
  writeFlushToken: number
  writeFlushRafId: number | null
  writeFlushTimeoutId: number | null
  writeInFlightGeneration: number | null
  writeInFlightTimeoutId: number | null
  selectionClipboardTimer: number | null
  selectionEndDispose: Disposable
}

export type TerminalRuntimeMetrics = {
  renderer: 'dom'
  writeBatchCount: number
  writeBytes: number
  writeMaxQueueBytes: number
  writeRecoveries: number
  writeBacklogRecoveries: number
  writeStallRecoveries: number
}

export function applyTerminalChrome(host: HTMLDivElement, themeID: string) {
  const themeBg = getTerminalTheme(themeID).colors.background ?? ''
  host.style.setProperty('background-color', themeBg)
  host.style.setProperty('box-sizing', 'border-box')
  host.style.setProperty('padding-inline-start', `${TERMINAL_LEFT_GUTTER_PX}px`)
}

export function loadFontSize(): number {
  const stored = localStorage.getItem(FONT_SIZE_KEY)
  if (stored !== null) {
    const parsed = parseInt(stored, 10)
    if (!isNaN(parsed) && parsed >= MIN_FONT_SIZE && parsed <= MAX_FONT_SIZE) {
      return parsed
    }
  }
  return 13
}

export function clearRuntimeWriteQueue(runtime: SessionRuntime) {
  if (runtime.writeFlushRafId !== null) {
    window.cancelAnimationFrame(runtime.writeFlushRafId)
    runtime.writeFlushRafId = null
  }
  if (runtime.writeFlushTimeoutId !== null) {
    window.clearTimeout(runtime.writeFlushTimeoutId)
    runtime.writeFlushTimeoutId = null
  }
  if (runtime.writeInFlightTimeoutId !== null) {
    window.clearTimeout(runtime.writeInFlightTimeoutId)
    runtime.writeInFlightTimeoutId = null
  }
  runtime.writeFlushToken += 1
  runtime.writeQueue = []
  runtime.writeQueueBytes = 0
  runtime.writeInFlightGeneration = null
}

export function clearRuntimeReconnectTimer(runtime: SessionRuntime) {
  if (runtime.reconnectTimer !== null) {
    window.clearTimeout(runtime.reconnectTimer)
    runtime.reconnectTimer = null
  }
}

export function clearRuntimeHandshakeTimer(runtime: SessionRuntime) {
  if (runtime.handshakeTimer !== null) {
    window.clearTimeout(runtime.handshakeTimer)
    runtime.handshakeTimer = null
  }
}

export function cleanupRuntimeHostResizeObserver(runtime: SessionRuntime) {
  runtime.hostResizeObserver?.disconnect()
  runtime.hostResizeObserver = null
  if (runtime.hostResizeRafId !== null) {
    window.cancelAnimationFrame(runtime.hostResizeRafId)
    runtime.hostResizeRafId = null
  }
}

export function refreshRuntimeRenderer(runtime: SessionRuntime): boolean {
  if (!runtime.terminal.element) {
    return false
  }
  runtime.terminal.refresh(0, Math.max(0, runtime.terminal.rows - 1))
  return true
}

export function sendRuntimeResize(runtime: SessionRuntime, cols: number, rows: number) {
  if (cols <= 0 || rows <= 0) {
    return
  }
  const socket = runtime.socket
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return
  }
  if (cols === runtime.lastSentCols && rows === runtime.lastSentRows) {
    return
  }
  socket.send(JSON.stringify({ type: 'resize', cols, rows }))
  runtime.lastSentCols = cols
  runtime.lastSentRows = rows
}

export function takeRuntimeWriteBatch(
  runtime: SessionRuntime,
  maxBytes: number,
): Uint8Array | null {
  if (runtime.writeQueueBytes <= 0 || runtime.writeQueue.length === 0) {
    return null
  }

  let batchBytes = 0
  let batchCount = 0
  for (const chunk of runtime.writeQueue) {
    if (batchBytes > 0 && batchBytes + chunk.byteLength > maxBytes) {
      break
    }
    batchBytes += chunk.byteLength
    batchCount += 1
    if (batchBytes >= maxBytes) {
      break
    }
  }

  const chunks = runtime.writeQueue.splice(0, batchCount)
  runtime.writeQueueBytes -= batchBytes

  if (chunks.length === 1) {
    return chunks[0]
  }

  const batch = new Uint8Array(batchBytes)
  let offset = 0
  for (const chunk of chunks) {
    batch.set(chunk, offset)
    offset += chunk.byteLength
  }
  return batch
}

export function isSocketOpenOrConnecting(socket: WebSocket | null): boolean {
  if (socket === null) {
    return false
  }
  return socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING
}

export function attachRuntimeHostDom(params: {
  runtime: SessionRuntime
  host: HTMLDivElement
  themeId: string
  allowWheelInAlternateBuffer: boolean
  suppressBrowserContextMenu: boolean
  isMobile: () => boolean
  getModifiers: () => TerminalModifiers
  isRuntimeActive: () => boolean
  allowInput?: (runtime: SessionRuntime) => boolean
  getInputGeneration?: () => number
  fitRuntime: (runtime: SessionRuntime) => void
  sendRuntimeInput: (runtime: SessionRuntime, input: TerminalInput) => boolean
}) {
  const {
    runtime,
    host,
    themeId,
    allowWheelInAlternateBuffer,
    suppressBrowserContextMenu,
    isMobile,
    getModifiers,
    isRuntimeActive,
    allowInput,
    fitRuntime,
    sendRuntimeInput,
  } = params

  if (!isRuntimeActive()) {
    return
  }
  if (!host.isConnected || runtime.terminal.element) {
    return
  }
  runtime.terminal.open(host)

  // Disable IME prediction/autocorrect on the hidden textarea so
  // mobile keyboards send characters one-by-one instead of buffering
  // whole words via composition.
  const ta = runtime.terminal.textarea
  if (ta) {
    ta.setAttribute('name', `terminal-input-${runtime.session.replace(/[^a-zA-Z0-9_-]+/g, '-')}`)
    ta.setAttribute('autocorrect', 'off')
    ta.setAttribute('autocomplete', 'off')
    ta.setAttribute('autocapitalize', 'off')
    ta.setAttribute('spellcheck', 'false')
    ta.setAttribute('writingsuggestions', 'false')

    // xterm finalizes composition asynchronously. Discard the entire
    // blocked composition before xterm can queue text for another target.
    let blockedComposition = false
    let compositionGeneration = 0
    const checkComposition = (event: Event) => {
      if (event.target !== ta) return
      if (event.type === 'compositionstart') {
        blockedComposition = false
        compositionGeneration = params.getInputGeneration?.() ?? 0
      } else if (
        runtime.isComposing &&
        compositionGeneration !== (params.getInputGeneration?.() ?? 0)
      ) {
        blockedComposition = true
      }
      if (!blockedComposition && (!allowInput || allowInput(runtime))) return
      blockedComposition = true
      ta.value = ''
      if (event.type === 'compositionend') {
        blockedComposition = false
        // A start delivered before the pause still needs a matching end.
        if (runtime.isComposing) return
      }
      event.stopPropagation()
    }
    const compositionEvents = ['compositionstart', 'compositionupdate', 'compositionend']
    for (const name of compositionEvents) host.addEventListener(name, checkComposition, true)
    // Track composition lifecycle and clear the textarea after each
    // cycle.  xterm.js never clears the textarea, so text accumulates
    // across compositions.  After cursor movement via ExtraKeys (which
    // bypass the textarea), the stale content causes xterm's substring-
    // based diff to re-send previously entered characters.
    //
    // Clearing happens in a setTimeout(fn, 0) queued AFTER xterm's own
    // setTimeout in _finalizeComposition(true), so xterm reads the
    // composed text first, then we reset the textarea for the next cycle.
    ta.addEventListener('compositionstart', () => {
      runtime.isComposing = true
    })
    ta.addEventListener('compositionend', () => {
      runtime.isComposing = false
      setTimeout(() => {
        if (!runtime.isComposing && ta.value !== '') {
          ta.value = ''
        }
      }, 0)
    })
    ta.addEventListener('focus', () => {
      if (!isMobile()) return
      requestAnimationFrame(() => {
        fitRuntime(runtime)
        runtime.terminal.scrollToBottom()
      })
    })

    // Mobile IMEs commonly keep a single letter in composition and only
    // let xterm emit it after the composition ends. A virtual modifier is
    // one-shot, so intercept that text input while it travels through the
    // terminal host: the ancestor capture phase runs before xterm's input
    // listener on the hidden textarea.
    const handleModifiedInput = (event: Event) => {
      if (event.target !== ta) return
      const inputEvent = event as InputEvent
      if (
        blockedComposition ||
        (runtime.isComposing && compositionGeneration !== (params.getInputGeneration?.() ?? 0)) ||
        (allowInput && !allowInput(runtime))
      ) {
        if (runtime.isComposing) blockedComposition = true
        ta.value = ''
        event.stopPropagation()
        return
      }
      const data = inputEvent.data
      if (
        !data ||
        data.length !== 1 ||
        !['insertText', 'insertCompositionText'].includes(inputEvent.inputType) ||
        Object.values(getModifiers()).every((state) => state === 'off')
      ) {
        return
      }
      if (!sendRuntimeInput(runtime, data)) return

      event.stopPropagation()
      ta.value = ''
      if (runtime.isComposing) {
        // Reset xterm's composition state without forwarding stale text.
        ta.dispatchEvent(new CompositionEvent('compositionend'))
      }
    }
    host.addEventListener('input', handleModifiedInput, true)
    runtime.modifiedInputDispose = {
      dispose: () => {
        for (const name of compositionEvents) host.removeEventListener(name, checkComposition, true)
        host.removeEventListener('input', handleModifiedInput, true)
      },
    }
  }

  if (suppressBrowserContextMenu) {
    const handleContextMenu = (event: Event) => {
      event.preventDefault()
    }
    host.addEventListener('contextmenu', handleContextMenu)
    runtime.contextMenuDispose = {
      dispose: () => {
        host.removeEventListener('contextmenu', handleContextMenu)
      },
    }
  }

  runtime.touchWheelDispose.dispose()
  runtime.touchWheelDispose = { dispose: () => undefined }
  if (isMobile() && allowWheelInAlternateBuffer) {
    const dispatchTarget = host.querySelector<HTMLElement>('.xterm-screen')
    runtime.touchWheelDispose = attachTouchWheelBridge({
      host,
      dispatchTarget: dispatchTarget ?? host,
    })
  }

  // FitAddon floors column/row counts, so a residual strip can appear.
  // Keep the xterm root in sync with theme background to hide it.
  applyTerminalChrome(host, themeId)
  const terminalElement = runtime.terminal.element as HTMLElement | undefined
  if (terminalElement) {
    terminalElement.style.backgroundColor = getTerminalTheme(themeId).colors.background ?? ''
  }
  refreshRuntimeRenderer(runtime)
  fitRuntime(runtime)
}

export function createSessionRuntime(params: {
  session: string
  fontSize: number
  themeId: string
  allowWheelInAlternateBuffer: boolean
  isSelectionMode: () => boolean
  isActiveSession: (session: string) => boolean
  onData: (runtime: SessionRuntime, data: string) => void
  onResize: (runtime: SessionRuntime, cols: number, rows: number) => void
}): SessionRuntime {
  const {
    session,
    fontSize,
    themeId,
    allowWheelInAlternateBuffer,
    isSelectionMode,
    isActiveSession,
    onData,
    onResize,
  } = params

  const terminal = new Terminal({
    // Required to switch unicode.activeVersion to the graphemes
    // provider below — xterm gates the unicode API behind this flag.
    allowProposedApi: true,
    customGlyphs: true,
    cursorBlink: true,
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize,
    lineHeight: 1,
    minimumContrastRatio: TERMINAL_MIN_CONTRAST_RATIO,
    rescaleOverlappingGlyphs: true,
    scrollback: 5000,
    smoothScrollDuration: 0,
    rightClickSelectsWord: false,
    theme: getTerminalTheme(themeId).colors,
  })

  // In alternate screen buffers (tmux/vim), xterm.js converts wheel
  // gestures into arrow key sequences. Keep this blocked by default,
  // but allow callers (tmux route) to opt-in so tmux can handle wheel.
  if (!allowWheelInAlternateBuffer) {
    terminal.attachCustomWheelEventHandler(() => {
      return terminal.buffer.active.type !== 'alternate'
    })
  }

  const fitAddon = new FitAddon()
  const clipboardAddon = new ClipboardAddon(undefined, createWebClipboardProvider())
  const webLinksAddon = new WebLinksAddon((event, uri) => {
    event.preventDefault()
    window.open(uri, '_blank', 'noopener,noreferrer')
  })
  // Align xterm's column-width table with modern tmux (Unicode 15 +
  // grapheme clusters). Without this, emoji, flags, ZWJ sequences and
  // CJK render as 1 column in xterm while tmux advances the cursor by
  // 2 — the buffer then drifts out of sync and the screen garbles.
  const unicodeGraphemesAddon = new UnicodeGraphemesAddon()

  terminal.loadAddon(fitAddon)
  terminal.loadAddon(clipboardAddon)
  terminal.loadAddon(webLinksAddon)
  terminal.loadAddon(unicodeGraphemesAddon)
  terminal.unicode.activeVersion = '15-graphemes'

  const runtime: SessionRuntime = {
    session,
    terminal,
    fitAddon,
    encoder: new TextEncoder(),
    socket: null,
    generation: 0,
    manualCloseReason: null,
    connectionState: 'disconnected',
    statusDetail: 'ready',
    cols: 0,
    rows: 0,
    lastSentCols: 0,
    lastSentRows: 0,
    isComposing: false,
    onDataDispose: { dispose: () => undefined },
    modifiedInputDispose: { dispose: () => undefined },
    onResizeDispose: { dispose: () => undefined },
    onSelectionDispose: { dispose: () => undefined },
    contextMenuDispose: { dispose: () => undefined },
    touchWheelDispose: { dispose: () => undefined },
    touchSelectionDispose: { dispose: () => undefined },
    hostResizeObserver: null,
    hostResizeRafId: null,
    reconnect: createReconnect(),
    reconnectTimer: null,
    handshakeTimer: null,
    writeQueue: [],
    writeQueueBytes: 0,
    writeFlushToken: 0,
    writeFlushRafId: null,
    writeFlushTimeoutId: null,
    writeInFlightGeneration: null,
    writeInFlightTimeoutId: null,
    selectionClipboardTimer: null,
    selectionEndDispose: { dispose: () => undefined },
  }

  runtime.onDataDispose = terminal.onData((data) => {
    onData(runtime, data)
  })

  runtime.onResizeDispose = terminal.onResize(({ cols, rows }) => {
    onResize(runtime, cols, rows)
  })

  // Copy xterm.js native selection (Shift+drag) to the system clipboard.
  // Async Clipboard can be debounced; the textarea fallback must run during
  // a real user event, so non-secure contexts flush on pointer/key end.
  const hasAsyncClipboard = () => (navigator.clipboard as Clipboard | undefined) != null
  const clearSelectionClipboardTimer = () => {
    if (runtime.selectionClipboardTimer === null) return
    window.clearTimeout(runtime.selectionClipboardTimer)
    runtime.selectionClipboardTimer = null
  }
  const writeCurrentSelection = () => {
    clearSelectionClipboardTimer()
    if (isSelectionMode()) return
    const text = terminal.getSelection()
    if (text) {
      void writeClipboardText(text)
    }
  }
  runtime.onSelectionDispose = terminal.onSelectionChange(() => {
    if (!hasAsyncClipboard()) return
    clearSelectionClipboardTimer()
    runtime.selectionClipboardTimer = window.setTimeout(() => {
      runtime.selectionClipboardTimer = null
      writeCurrentSelection()
    }, SELECTION_CLIPBOARD_DEBOUNCE_MS)
  })
  const writeSelectionOnUserEnd = () => {
    if (hasAsyncClipboard()) return
    if (!isActiveSession(runtime.session)) return
    writeCurrentSelection()
  }
  document.addEventListener('pointerup', writeSelectionOnUserEnd, true)
  document.addEventListener('mouseup', writeSelectionOnUserEnd, true)
  document.addEventListener('touchend', writeSelectionOnUserEnd, true)
  document.addEventListener('keyup', writeSelectionOnUserEnd, true)
  runtime.selectionEndDispose = {
    dispose: () => {
      document.removeEventListener('pointerup', writeSelectionOnUserEnd, true)
      document.removeEventListener('mouseup', writeSelectionOnUserEnd, true)
      document.removeEventListener('touchend', writeSelectionOnUserEnd, true)
      document.removeEventListener('keyup', writeSelectionOnUserEnd, true)
    },
  }

  return runtime
}

export function disposeSessionRuntimeResources(runtime: SessionRuntime) {
  cleanupRuntimeHostResizeObserver(runtime)
  runtime.onDataDispose.dispose()
  runtime.modifiedInputDispose.dispose()
  runtime.onResizeDispose.dispose()
  runtime.onSelectionDispose.dispose()
  runtime.selectionEndDispose.dispose()
  if (runtime.selectionClipboardTimer !== null) {
    window.clearTimeout(runtime.selectionClipboardTimer)
    runtime.selectionClipboardTimer = null
  }
  runtime.contextMenuDispose.dispose()
  runtime.touchWheelDispose.dispose()
  runtime.touchSelectionDispose.dispose()
  clearRuntimeWriteQueue(runtime)
  runtime.terminal.dispose()
}
