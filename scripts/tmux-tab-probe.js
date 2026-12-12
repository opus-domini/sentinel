;(() => {
  // Install before the SPA opens its sockets. Count traffic without suppressing messages.
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const query = (selector) => document.querySelector(selector)
  const all = (selector) => [...document.querySelectorAll(selector)]
  const byLabel = (label) => query('[aria-label="' + label + '"]')
  const tab = (name) => all('[role=tab]').find((el) => el.textContent === name)
  const sockets = new Set()
  let current
  const elapsed = () => Math.round((performance.now() - current.start) * 10) / 10
  const originalFetch = window.fetch
  window.fetch = async (...args) => {
    const op = current
    const path = new URL(args[0], location.href).pathname
    if (!op || !path.startsWith('/api/tmux/')) return originalFetch(...args)
    const method = args[1]?.method ?? 'GET'
    const key = method === 'GET' ? path.split('/').at(-1) : 'mutation'
    op.events.push([elapsed(), key])
    op.calls[key] = (op.calls[key] ?? 0) + 1
    try {
      if (op.hold && path.endsWith('/' + op.hold)) {
        await new Promise((resolve) => (window.releaseCommand = resolve))
        window.releaseCommand = null
        if (op.reject) throw Error('Injected rejection')
      }
      const response = await originalFetch(...args)
      if (key === 'mutation' && current === op) op.http = elapsed()
      return response
    } catch (err) {
      if (err.name === 'AbortError') op.cancelled++
      throw err
    }
  }
  window.WebSocket = new Proxy(WebSocket, {
    construct(Socket, args) {
      const ws = new Socket(...args)
      sockets.add(ws)
      ws.addEventListener('close', () => sockets.delete(ws))
      if (new URL(ws.url).pathname === '/ws/events')
        ws.addEventListener('message', (event) => {
          if (!current || typeof event.data !== 'string') return
          const msg = JSON.parse(event.data)
          if (msg.type?.startsWith('tmux.'))
            current.events.push([elapsed(), msg.payload?.action || msg.type])
        })
      if (new URL(ws.url).pathname === '/ws/tmux') {
        ws.addEventListener('message', (event) => {
          if (!current || typeof event.data !== 'string') return
          const frame = JSON.parse(event.data)
          if (frame.type === 'status' && frame.state === 'attached') current.attach = elapsed()
        })
      }
      return ws
    },
  })
  const state = () => {
    const panel = query('[data-tmux-session]')
    return {
      session: panel?.dataset.tmuxSession,
      ready: panel?.dataset.targetReady === 'true',
      windows: all('[data-window-id]').map((el) => el.dataset.windowId),
      panes: all('[data-pane-id]').map((el) => el.dataset.paneId),
      window: query('[data-window-id][data-active-tab=true]')?.dataset.windowId,
      pane: query('[data-pane-id][data-active-tab=true]')?.dataset.paneId,
    }
  }
  const inputNotices = () =>
    all('article[role=alert] strong').filter((el) => el.textContent === 'Input paused')
  window.lab = {
    inputPaused: () => inputNotices().length > 0,
    disconnect() {
      for (const ws of sockets) ws.close(4001, 'fixture disconnect')
      return true
    },
    state,
    resources() {
      return {
        ...window.__SENTINEL_TERMINAL_METRICS,
        ...window.__SENTINEL_TMUX_METRICS,
        heap: performance.memory?.usedJSHeapSize,
        tabs: all('[role=tab]').length,
        dom: all('.xterm').length,
        socketCount: sockets.size,
        ptys: [...sockets].filter((ws) => new URL(ws.url).pathname === '/ws/tmux').length,
      }
    },
    async measure(action, target, observe, hold = '', reject = false, marker = 'LAB_READY') {
      const prev = state()
      const priorNotices = new Set(inputNotices())
      let button
      if (action === 'session') {
        byLabel('New session').click()
        await delay(45)
        const field = byLabel('Session name')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, target)
        field.dispatchEvent(new Event('input', { bubbles: true }))
        await delay(20)
        button = query('[role=dialog] button[type=submit]')
      } else if (action === 'switch') button = tab(target)
      else if (action === 'detach') button = byLabel('Close ' + target + ' tab')
      else if (action === 'window') button = byLabel('Create blank window')
      else if (action === 'split') button = byLabel('Split vertical')
      else if (action === 'selectWindow')
        button = all('[data-window-id]')[target].querySelector('button')
      else if (action === 'selectPane')
        button = all('[data-pane-id]')[target].querySelector('button')
      else if (action === 'closePane') button = all('[aria-label^="Close pane "]')[target]
      else button = all('[aria-label^="Close window #"]')[target]
      if (!button || button.disabled) throw Error('Missing or disabled control for ' + action)
      const op = (current = {
        start: performance.now(),
        action,
        hold,
        reject,
        calls: {},
        events: [],
        cancelled: 0,
        reversals: 0,
      })
      const switching = ['session', 'switch'].includes(action)
      const changingPane = ['split', 'closePane'].includes(action)
      const changingWindow = ['window', 'closeWindow', 'middle'].includes(action)
      let last = JSON.stringify(prev)
      let reached = false
      let firstCreated
      let removed = false
      const closedID = action === 'closePane' ? prev.panes[target] : prev.windows[target]
      const includesAll = (actual, expected) => expected.every((id) => actual.includes(id))
      const exact = (actual, expected) =>
        actual.length === expected.length && includesAll(actual, expected)
      const added = (actual, before, selected) => {
        if (!firstCreated && selected && !before.includes(selected)) firstCreated = selected
        return firstCreated && selected === firstCreated && exact(actual, [...before, firstCreated])
      }
      const sample = () => {
        const view = state()
        const key = JSON.stringify(view)
        if (key !== last || query('[role=dialog] [aria-busy=true]')) {
          if (op.feedback === undefined) {
            op.feedback = elapsed()
            requestAnimationFrame(() => {
              if (current === op) op.frame = elapsed()
            })
          }
          if (last !== key) op.stable = elapsed()
          last = key
        }
        let hit
        if (action === 'split')
          hit = view.window === prev.window && added(view.panes, prev.panes, view.pane)
        if (action === 'window') hit = added(view.windows, prev.windows, view.window)
        if (changingPane || changingWindow) {
          const before = changingPane ? prev.panes : prev.windows
          const actual = changingPane ? view.panes : view.windows
          const closing = ['closePane', 'closeWindow', 'middle'].includes(action)
          const survivors = closing ? before.filter((id) => id !== closedID) : before
          if (!includesAll(actual, survivors)) op.missing = true
          if (closing) {
            if (!actual.includes(closedID)) removed = true
            else if (removed) op.revived = true
            const selected = changingPane ? view.pane : view.window
            const previous = changingPane ? prev.pane : prev.window
            const expected =
              previous !== closedID
                ? previous
                : action === 'middle'
                  ? before[0]
                  : survivors.length === 1
                    ? survivors[0]
                    : undefined
            hit = exact(actual, survivors) && !!selected && (!expected || selected === expected)
          }
        }
        if (action === 'selectWindow') hit = view.window === prev.windows[target]
        if (action === 'selectPane') hit = view.pane === prev.panes[target]
        if (switching) {
          hit = view.session === target && !!view.pane && !!view.window
          if (
            op.attach &&
            op.marker === undefined &&
            query('.xterm:not(.hidden *) .xterm-screen')?.textContent.includes(marker)
          )
            op.marker = elapsed()
        }
        if (action === 'detach') hit = !tab(target)
        if (hit && !reached) op.identity = elapsed()
        if (reached && !hit) op.reversals++
        reached = !!hit
      }
      const listener = new MutationObserver(sample)
      listener.observe(document.body, {
        childList: true,
        attributes: true,
        subtree: true,
        characterData: true,
      })
      button.click()
      if (hold) {
        window.completeHeld = () => {
          sample()
          listener.disconnect()
          current = null
          delete window.completeHeld
          return { reversals: op.reversals, missing: !!op.missing, revived: !!op.revived }
        }
        return
      }
      await delay(observe)
      listener.disconnect()
      sample()
      if (inputNotices().some((notice) => !priorNotices.has(notice)))
        throw Error('Unexpected input warning during ' + action)
      op.state = state()
      op.stable = Math.max(op.stable || 0, op.attach || 0)
      if (
        op.missing ||
        op.revived ||
        !reached ||
        !op.state.ready ||
        !op.state.window ||
        !op.state.pane
      )
        throw Error('Unsettled ' + JSON.stringify(op))
      current = null
      return op
    },
  }
})()
