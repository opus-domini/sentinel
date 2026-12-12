import type { ReactNode } from 'react'
import { HelpDialogShell } from '@/components/HelpDialogShell'

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded border border-border bg-surface-overlay px-1 font-mono text-[10px] text-foreground">
      {children}
    </kbd>
  )
}

type Shortcut = { keys: string; desc: string }

const tmuxShortcuts: ReadonlyArray<Shortcut> = [
  { keys: 'Ctrl-b [', desc: 'Copy mode (scroll history, q to exit)' },
  { keys: 'Ctrl-b c', desc: 'Create new window' },
  { keys: 'Ctrl-b n', desc: 'Next window' },
  { keys: 'Ctrl-b p', desc: 'Previous window' },
  { keys: 'Ctrl-b d', desc: 'Detach from session' },
  { keys: 'Ctrl-b %', desc: 'Split pane vertically' },
  { keys: 'Ctrl-b "', desc: 'Split pane horizontally' },
  { keys: 'Ctrl-b o', desc: 'Switch to next pane' },
  { keys: 'Ctrl-b x', desc: 'Close current pane' },
  { keys: 'Ctrl-b ,', desc: 'Rename current window' },
]

const shellShortcuts: ReadonlyArray<Shortcut> = [
  { keys: 'Ctrl-c', desc: 'Interrupt running command' },
  { keys: 'Ctrl-l', desc: 'Clear screen' },
  { keys: 'Ctrl-a', desc: 'Move cursor to start of line' },
  { keys: 'Ctrl-e', desc: 'Move cursor to end of line' },
]

export default function TmuxHelpDialog({ triggerClassName }: { triggerClassName?: string }) {
  return (
    <HelpDialogShell
      title="About Terminal"
      description="How the Sentinel terminal interface works."
      triggerClassName={triggerClassName}
    >
      <section>
        <h3 className="mb-1 font-medium text-foreground">Sessions</h3>
        <p>
          Each tab maps to a tmux session running on the host. Sessions persist across disconnects —
          closing a tab detaches without killing the session. Use the sidebar to create, attach, or
          kill sessions.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Workspace tabs</h3>
        <p>
          Enter selects a tab. On draggable tabs, press Space, move with the arrow keys and press
          Space again to drop. Escape cancels.
        </p>
        <p>
          Ctrl + Page Up or Page Down switches windows. Add Shift to move one. Ctrl + T creates a
          window and Ctrl + W closes it when the browser passes the shortcut through. Locking
          windows keeps navigation available and disables changes to the window list in Sentinel.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Terminal</h3>
        <p>
          The terminal is rendered with xterm.js and connected to the host via a WebSocket PTY.
          Input and output are streamed in real time.
        </p>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Keyboard Shortcuts — tmux</h3>
        <div className="space-y-1.5">
          {tmuxShortcuts.map(({ keys, desc }) => (
            <div key={keys} className="flex items-start gap-2 text-xs">
              <Kbd>{keys}</Kbd>
              <span className="pt-0.5 text-muted-foreground">{desc}</span>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3 className="mb-1 font-medium text-foreground">Keyboard Shortcuts — Shell</h3>
        <div className="space-y-1.5">
          {shellShortcuts.map(({ keys, desc }) => (
            <div key={keys} className="flex items-start gap-2 text-xs">
              <Kbd>{keys}</Kbd>
              <span className="pt-0.5 text-muted-foreground">{desc}</span>
            </div>
          ))}
        </div>
      </section>
    </HelpDialogShell>
  )
}
