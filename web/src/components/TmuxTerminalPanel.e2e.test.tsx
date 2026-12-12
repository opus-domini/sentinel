// @vitest-environment jsdom
import { useReducer, useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TmuxTerminalPanel from './TmuxTerminalPanel'
import { TooltipProvider } from './ui/tooltip'
import { tabsReducer } from '@/tabsReducer'

const viewport = vi.hoisted(() => ({ compactLayout: false, touchOptimized: false }))
vi.mock('@/contexts/ViewportContext', () => ({ useViewport: () => viewport }))

const baseProps = {
  connectionState: 'connected' as const,
  statusDetail: 'ready',
  sidebarCollapsed: false,
  allSessions: ['dev', 'ops'],
  sessionLaunchers: [],
  openTabs: ['dev', 'ops'],
  activeSession: 'dev',
  inspectorLoading: false,
  inspectorError: '',
  windows: [],
  panes: [],
  activeWindowIndex: null,
  activePaneID: null,
  termCols: 120,
  termRows: 40,
  getTerminalHostRef: () => () => {},
  onToggleSidebarOpen: () => {},
  onSelectWindow: () => {},
  onSelectPane: () => {},
  onRenameWindow: () => {},
  onRenamePane: () => {},
  onCreateWindow: () => {},
  launchers: [],
  recentLauncher: null,
  onLaunchLauncher: () => {},
  onOpenLaunchers: () => {},
  onReorderWindow: () => {},
  onCloseWindow: () => {},
  onSplitPaneVertical: () => {},
  onSplitPaneHorizontal: () => {},
  onClosePane: () => {},
  onRenameTab: () => {},
  onKillTab: () => {},
  onSelectTab: () => {},
  onCloseTab: () => {},
  onReorderTabs: () => {},
  onOpenCreateSession: () => {},
  onResync: () => {},
}

const windows = [0, 1].map((index) => ({
  session: 'dev',
  active: index === 0,
  index,
  tmuxWindowId: `@${index}`,
  panes: 1,
  name: 'shell',
  displayName: 'shell',
}))
const panes = [
  {
    session: 'dev',
    windowIndex: 0,
    paneIndex: 0,
    paneId: '%0',
    title: 'shell',
    active: true,
    tty: '',
  },
]
type Props = Partial<Parameters<typeof TmuxTerminalPanel>[0]>
function Workspace(props: Props) {
  const [state, dispatch] = useReducer(tabsReducer, {
    openTabs: ['ops', 'dev'],
    activeSession: new URLSearchParams('?session=dev').get('session')!,
    activeEpoch: 0,
  })
  const [pending, setPending] = useState(false)
  return (
    <TooltipProvider>
      <TmuxTerminalPanel
        {...baseProps}
        sidebarCollapsed
        windows={windows}
        panes={panes}
        activePaneID="%0"
        activeWindowIndex={0}
        {...state}
        onSelectTab={(session) => dispatch({ type: 'activate', session })}
        onCloseTab={(session) => dispatch({ type: 'close', session })}
        onRenameTab={(oldName) => dispatch({ type: 'rename', oldName, newName: 'build' })}
        targetPending={pending}
        onSplitPaneVertical={() => setPending(true)}
        onClosePane={() => setPending(true)}
        {...props}
        onLaunchLauncher={(id) => {
          setPending(true)
          props.onLaunchLauncher?.(id)
        }}
      />
    </TooltipProvider>
  )
}
const button = (name: string) => screen.getByRole('button', { name })
describe('tmux workspace controls', () => {
  afterEach(() => {
    cleanup()
    viewport.touchOptimized = false
  })
  it('honors the lock for all mutation shortcuts and the final pane while allowing navigation', () => {
    const create = vi.fn(),
      close = vi.fn(),
      move = vi.fn(),
      select = vi.fn()
    render(
      <Workspace
        onCreateWindow={create}
        onCloseWindow={close}
        onReorderWindow={move}
        onSelectWindow={select}
      />,
    )
    fireEvent.click(button('Lock window controls'))
    for (const repeat of [false, true]) {
      for (const key of ['t', 'w', 'PageDown'])
        fireEvent.keyDown(document, { key, ctrlKey: true, repeat, shiftKey: key === 'PageDown' })
    }
    fireEvent.keyDown(document, { key: 'PageDown', ctrlKey: true })
    expect(select).toHaveBeenCalledWith(windows[1])
    expect(screen.queryByLabelText('Close pane %0')).toBeNull()
    expect(screen.queryByLabelText('Open launcher menu')).toBeNull()
    fireEvent.click(button('Unlock window controls'))
    for (const key of ['w', 't', 'PageUp'])
      fireEvent.keyDown(document, { key, ctrlKey: true, repeat: true, shiftKey: key === 'PageUp' })
    expect(close).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(move).not.toHaveBeenCalled()
    expect(button('Close pane %0')).toBeTruthy()
  })
  it('preserves a linked tab through rename and detaches the last tab without killing', () => {
    const kill = vi.fn()
    render(<Workspace onKillTab={kill} />)
    const selected = screen.getByRole('tab', { name: 'dev', selected: true })
    fireEvent.contextMenu(selected)
    fireEvent.click(screen.getByRole('menuitem', { name: /Rename/ }))
    expect(screen.getByRole('tab', { name: 'build', selected: true })).toBeTruthy()
    fireEvent.click(button('Close build tab'))
    fireEvent.click(button('Close ops tab'))
    expect(screen.queryByRole('tab')).toBeNull()
    expect(kill).not.toHaveBeenCalled()
  })
  it('restores focus after split confirmation and respects later navigation', () => {
    const focus = vi.fn()
    const view = render(<Workspace onFocusTerminal={focus} />)
    fireEvent.click(button('Split vertical'))
    expect(focus).not.toHaveBeenCalled()
    view.rerender(<Workspace targetPending={false} onFocusTerminal={focus} />)
    expect(focus).toHaveBeenCalledTimes(1)
    view.rerender(<Workspace key="close" onFocusTerminal={focus} />)
    fireEvent.click(button('Close pane %0'))
    expect(button('Close pane %0').hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: 'ops' }))
    view.rerender(<Workspace key="close" targetPending={false} onFocusTerminal={focus} />)
    expect(focus).toHaveBeenCalledTimes(1)
  })
  it('keeps the confirmed controls on launcher failure', () => {
    const launch = vi.fn(),
      focus = vi.fn()
    const launcher = {
      id: 'lab',
      name: 'Lab',
      icon: '',
      command: 'echo',
      cwdMode: 'session' as const,
      cwdValue: '',
      windowName: '',
      userMode: 'session' as const,
      createdAt: '',
      updatedAt: '',
      lastUsedAt: '',
    }
    const view = render(
      <Workspace launchers={[launcher]} onLaunchLauncher={launch} onFocusTerminal={focus} />,
    )
    fireEvent.pointerDown(button('Open launcher menu'), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByText('Lab'))
    expect(launch).toHaveBeenCalledWith('lab')
    view.rerender(
      <Workspace targetPending={false} inspectorError="Launcher failed" onFocusTerminal={focus} />,
    )
    expect(button('Select window #0 shell').getAttribute('aria-current')).toBe('true')
    expect(focus).not.toHaveBeenCalled()
  })
  it('binds touch after loading and does not refocus the keyboard', () => {
    viewport.touchOptimized = true
    const focus = vi.fn()
    const view = render(<Workspace panes={[]} inspectorLoading onFocusTerminal={focus} />)
    view.rerender(<Workspace onFocusTerminal={focus} />)
    const chip = button('Select pane #0 shell')
    const strip = chip.closest<HTMLElement>('[data-sentinel-pane-strip-scroll]')!
    const touch = { identifier: 2, clientX: 80, clientY: 15 }
    fireEvent.touchStart(strip, { touches: [touch], changedTouches: [touch] })
    const moved = { ...touch, clientX: 41 }
    fireEvent.touchMove(strip, { touches: [moved], changedTouches: [moved] })
    expect(strip.scrollLeft).toBe(39)
    fireEvent.click(chip)
    expect(focus).not.toHaveBeenCalled()
  })
})
