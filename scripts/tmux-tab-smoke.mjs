// All tmux commands, including daemon children, inherit one fresh private socket.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  appendFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { userInfo } from 'node:os'
import { basename, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const [mode, arg] = process.argv.slice(2)
assert(
  mode === '--duration'
    ? /^[1-9]\d*[mh]$/.test(arg)
    : mode === '--samples' && /^[1-9]\d*$/.test(arg),
  'Use --samples 100 or --duration 8h',
)
const duration = mode === '--duration' ? parseInt(arg) * (arg.endsWith('h') ? 3600 : 60) * 1000 : 0
const root = mkdtempSync(resolve('.work/tmp/tabs-'))
const name = basename(root)
const output = root + '.jsonl'
const binary = root + '/sentinel'
const runtime = '/run/user/' + process.getuid()
const env = {
  PATH: process.env.PATH,
  USER: userInfo().username,
  HOME: root,
  SHELL: '/bin/bash',
  HISTFILE: '/dev/null',
  TERM: 'xterm-256color',
  LANG: 'C.UTF-8',
  XDG_RUNTIME_DIR: runtime,
  DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + runtime + '/bus',
  TMUX_TMPDIR: root + '/tm',
}
const expectedSocket = env.TMUX_TMPDIR + '/tmux-' + process.getuid() + '/default'
const sessions = new Set()
const clients = new Set()
const base = ['labalpha', 'labbeta', 'labgamma', 'labdelta']
let daemon, url
const command = (bin, args, options = {}) =>
  execFileSync(bin, args, { encoding: 'utf8', timeout: 30000, ...options }).trim()
const tm = (...args) => command('tmux', ['-f', '/dev/null', ...args], { env, cwd: root })
function isolated() {
  assert.equal(tm('display-message', '-p', '#{socket_path}'), expectedSocket)
  assert.deepEqual(
    tm('list-sessions', '-F', '#{session_name}').split('\n').sort(),
    [...sessions].sort(),
  )
}
function change(...args) {
  isolated()
  return tm(...args)
}
function add(session) {
  assert.match(session, /^lab[a-z0-9]+$/)
  if (sessions.size) isolated()
  else assert(!existsSync(expectedSocket))
  tm('new-session', '-d', '-s', session, 'exec env PS1=LAB_READY /bin/bash --norc --noprofile -i')
  sessions.add(session)
  isolated()
}
function remove(session) {
  assert(sessions.has(session))
  change('kill-session', '-t', '=' + session)
  sessions.delete(session)
}
const browser = (args, client = '', input) =>
  command('agent-browser', ['--session', name + client, ...args], { input })
function js(code, client = '') {
  const out = browser(['eval', '--stdin'], client, code)
  if (out && out !== 'undefined') return JSON.parse(out)
}
function record(data) {
  const line = JSON.stringify({ time: new Date().toISOString(), ...data })
  appendFileSync(output, line + '\n')
  console.log(line)
}
async function start() {
  isolated()
  const port = new URL(url).port
  daemon = spawn(binary, ['daemon'], {
    cwd: root,
    stdio: 'ignore',
    env: {
      ...env,
      SENTINEL_SERVER_HOST: '127.0.0.1',
      SENTINEL_SERVER_PORT: port,
      SENTINEL_DATA_DIR: root,
      SENTINEL_STORAGE_PATH: root + '/db',
      SENTINEL_CONFIG: root + '/config.toml',
      SENTINEL_LOG_LEVEL: 'debug',
      SENTINEL_LOG_PATH: root + '/runtime.log',
    },
  })
  for (let i = 0; i < 80; i++) {
    await wait(50)
    assert.equal(daemon.exitCode, null, 'daemon exited')
    const response = await fetch(url + '/api/tmux/sessions').catch(() => null)
    if (!response?.ok) continue
    const { data } = await response.json()
    assert.deepEqual(data.sessions.map((s) => s.name).sort(), [...sessions].sort())
    return
  }
  throw Error('Daemon did not start')
}
async function stop() {
  if (daemon && daemon.exitCode === null) {
    daemon.kill('SIGTERM')
    await once(daemon, 'exit')
  }
  daemon = undefined
}
function disconnect(client) {
  browser(['close'], client)
  clients.delete(client)
}
async function open(client = '') {
  isolated()
  clients.add(client)
  browser(['--init-script', root + '/init.js', 'open', url + '/tmux?session=labalpha'], client)
  browser(['set', 'viewport', '1440', '900'], client)
  browser(['wait', '--fn', 'window.lab?.state().ready && !!window.lab.state().pane'], client)
  await wait(1200)
}
function compare(view) {
  const rows = tm(
    'list-panes',
    '-s',
    '-t',
    '=' + view.session,
    '-F',
    '#{window_id} #{window_active} #{pane_id} #{pane_active}',
  )
    .split('\n')
    .map((row) => row.split(' '))
  const focused = rows.filter((row) => row[1] === '1')
  assert.deepEqual(view.windows, [...new Set(rows.map((row) => row[0]))])
  assert.deepEqual([...view.panes].sort(), focused.map((row) => row[2]).sort())
  assert.equal(view.window, focused[0][0])
  assert.equal(view.pane, focused.find((row) => row[3] === '1')[2])
}
async function steady() {
  await wait(300)
  const r = js('lab.resources()')
  for (const k of ['terminals', 'hostCallbacks', 'hosts', 'dom']) assert.equal(r[k], r.tabs, k)
  assert.equal(r.pendingOperations, 0)
  assert.equal(r.queuedBytes, 0)
  assert.equal(r.sockets, 1)
  assert.equal(r.ptys, 1)
  assert.equal(r.socketCount, 2)
  assert.equal(tm('list-clients', '-F', '#{client_pid}').split('\n').filter(Boolean).length, 1)
  compare(js('lab.state()'))
  const rss = Number(command('ps', ['-o', 'rss=', '-p', String(daemon.pid)]))
  const ticks = readFileSync(root + '/runtime.log', 'utf8').matchAll(
    /watchtower collection" elapsed_us=(\d+)/g,
  )
  return { rss, ...r, collectorMs: dist(Array.from(ticks, (m) => +m[1] / 1000).slice(-60)) }
}
function dist(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  return [0.5, 0.95, 1].map((q) => sorted[Math.ceil(q * sorted.length) - 1])
}
const timings = []
let markerSeq = 0
function measure(action, target = 0, observe = 2150) {
  isolated()
  let marker = 'LAB_READY'
  if (action === 'switch') {
    marker = 'LAB_READY_' + ++markerSeq + '_'
    change('send-keys', '-t', '=' + target + ':', 'echo ' + marker, 'Enter')
  }
  const result = js(
    'lab.measure(...' + JSON.stringify([action, target, observe, '', false, marker]) + ')',
  )
  if (action === 'session') sessions.add(target)
  isolated()
  compare(result.state)
  const { state, start, hold, reject, ...stats } = result
  if ((result.calls.windows || 0) > 1 || (result.calls.sessions || 0) > 1) record({ extra: stats })
  if (result.reversals) throw Error('Reversal ' + JSON.stringify(stats))
  if (action !== 'detach') timings.push(stats)
  return result
}
function validate(results, n) {
  for (const kind of [
    'window',
    'selectWindow',
    'closeWindow',
    'middle',
    'split',
    'selectPane',
    'closePane',
    'session',
    'switch',
  ]) {
    const rows = results[kind]
    assert.equal(rows.n, n * (kind === 'switch' ? 2 : 1))
    const budget = kind === 'session' ? 500 : kind === 'switch' ? 250 : 150
    assert(rows.frame[1] <= 50, kind + ' frame p95 ' + rows.frame[1])
    assert(rows.stable[1] <= budget, kind + ' stable p95 ' + rows.stable[1])
    assert.equal(rows.cancelled, 0, kind + ' cancelled reads')
    const expected =
      kind === 'switch' ? '0/1/1/0' : kind.startsWith('select') ? '1/1/1/0' : '1/1/1/1'
    assert.deepEqual(
      rows.counts,
      { [expected]: rows.n },
      kind + ' requests ' + JSON.stringify(rows.counts),
    )
  }
}
function summarize() {
  const classes = {}
  for (const kind of new Set(timings.map((t) => t.action))) {
    const group = timings.filter((t) => t.action === kind)
    const columns = {}
    for (const k of ['feedback', 'frame', 'http', 'identity', 'stable', 'attach', 'marker']) {
      const values = group.map((t) => t[k]).filter(Number.isFinite)
      const switching = kind === 'switch' || kind === 'session'
      if (k === 'http' ? kind !== 'switch' : k === 'attach' || k === 'marker' ? switching : true)
        assert.equal(values.length, group.length, kind + ' missing ' + k)
      if (values.length) columns[k] = dist(values)
    }
    const counts = {}
    for (const t of group) {
      const key = ['mutation', 'windows', 'panes', 'sessions'].map((k) => t.calls[k] || 0).join('/')
      counts[key] = (counts[key] || 0) + 1
    }
    classes[kind] = {
      n: group.length,
      ...columns,
      counts,
      cancelled: group.reduce((s, t) => s + t.cancelled, 0),
    }
  }
  timings.length = 0
  return classes
}
function cycle(observe) {
  measure('window', 0, observe)
  measure('selectWindow', 0, observe)
  measure('closeWindow', 1, observe)
  measure('split', 0, observe)
  measure('selectPane', 0, observe)
  measure('closePane', 1, observe)
}
function middle(observe) {
  measure('window', 0, 300)
  measure('window', 0, 300)
  measure('selectWindow', 0, 300)
  measure('selectWindow', 1, 300)
  timings.splice(-4)
  measure('middle', 1, observe)
  measure('closeWindow', 1, 300)
  timings.pop()
}
async function round(observe) {
  cycle(observe)
  middle(observe)
  measure('switch', 'labbeta', observe)
  measure('switch', 'labalpha', observe)
  const created = base[3]
  remove(created)
  await wait(1450)
  measure('session', created, observe)
  measure('switch', 'labalpha', 350)
  timings.pop()
}
async function samples(n) {
  await round(500)
  record({ warmup: summarize(), resources: await steady() })
  for (let i = 1; i <= n; i++) {
    await round(2150)
    if (i % 10 === 0) record({ round: i, resources: await steady() })
  }
  const results = summarize()
  record({ results, resources: await steady() })
  if (n >= 100) validate(results, n)
}
async function until(check, timeout = 2500) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (check()) return Date.now() - started
    await wait(60)
  }
  throw Error('Recovery timed out: ' + JSON.stringify(js('[lab.state(), lab.resources()]')))
}
async function recover() {
  isolated()
  const before = js('lab.resources()')
  js(
    "Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));true",
  )
  await wait(250)
  change('new-window', '-t', '=labalpha:')
  js("delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));true")
  const resume = await until(() => js('lab.state().windows.length===2 && lab.state().ready'))
  compare(js('lab.state()'))
  measure('closeWindow', 1, 500)
  const start = Date.now()
  js('lab.disconnect()')
  await until(
    () =>
      js('lab.resources().wsOpenCount') > before.wsOpenCount &&
      js('lab.state().ready && lab.resources().ptys===1'),
  )
  const reconnectMs = Date.now() - start
  record({ resumeMs: resume, reconnectMs, resources: await steady() })
  assert(resume <= 2000 && reconnectMs <= 2000, 'recovery exceeded 2 seconds')
}
async function adversarial() {
  const other = '-peer'
  const held = (action, id, endpoint, reject = false) => {
    isolated()
    js('lab.measure(...' + JSON.stringify([action, id, 400, endpoint, reject]) + ')')
    browser(['wait', '--fn', '!!window.releaseCommand'])
  }
  const release = async (rejected = false) => {
    js('window.releaseCommand()')
    await wait(700)
    const transition = js('window.completeHeld()')
    assert(!transition.missing && !transition.revived, JSON.stringify(transition))
    if (!rejected) assert.equal(transition.reversals, 0)
  }
  const recipients = (marker) =>
    tm('list-panes', '-s', '-t', '=labalpha', '-F', '#{pane_id}')
      .split('\n')
      .filter((id) => tm('capture-pane', '-p', '-t', id).includes(marker))
  const type = async (client, marker) => {
    isolated()
    assert(
      js("document.activeElement?.classList.contains('xterm-helper-textarea')", client),
      'terminal focus lost',
    )
    browser(['keyboard', 'type', marker], client)
    await wait(150)
  }
  measure('window', 0, 500)
  const original = js('lab.state().pane')
  for (const reject of [true, false]) {
    const marker = reject ? '#HOLDREJECT' : '#HOLDSUCCESS'
    held('selectWindow', 0, 'select-window', reject)
    if (reject) {
      js('{ const terminal = document.activeElement; terminal.blur(); terminal.focus() }; true')
      assert(!js('lab.inputPaused()'), 'focus alone triggered a blocked-input warning')
    }
    await type('', marker)
    assert(js('lab.inputPaused()'), 'blocked typing did not warn the user')
    assert.deepEqual(recipients(marker), [])
    await release(reject)
    assert.deepEqual(recipients(marker), [])
    assert.equal(js('lab.state().pane') === original, reject)
  }
  measure('closeWindow', 1, 500)
  measure('split', 0, 500)
  await open(other)
  for (const index of [0, 1]) {
    const { state } = measure('selectPane', index, 700)
    for (const client of ['', other]) {
      compare(js('lab.state()', client))
      const marker = '#RECIPIENT' + index + (client ? 'B' : 'A')
      await type(client, marker)
      assert.deepEqual(recipients(marker), [state.pane])
      browser(['press', 'Control+c'], client)
    }
  }
  disconnect(other)
  measure('closePane', 1, 500)
  measure('window', 0, 500)
  const before = measure('window', 0, 500).state.windows
  held('closeWindow', 1, 'kill-window')
  change('swap-window', '-d', '-s', '=labalpha:1', '-t', '=labalpha:2')
  await release()
  assert.deepEqual(js('lab.state().windows'), [before[0], before[2]])
  compare(js('lab.state()'))
  measure('closeWindow', 1, 500)
  await recover()
  // Race a presumed final close against an external creation.
  held('closeWindow', 0, 'kill-window')
  const survivor = change('new-window', '-P', '-F', '#{window_id}', '-t', '=labalpha:')
  await release()
  assert.deepEqual(js('lab.state().windows'), [survivor])
  compare(js('lab.state()'))
  // Remove every session from outside the browser, including the active one.
  for (const session of [...sessions]) remove(session)
  await until(
    () =>
      js('lab.resources().tabs===0 && lab.resources().terminals===0 && lab.resources().ptys===0'),
    3500,
  )
  const removed = js('lab.resources()')
  for (const key of [
    'terminals',
    'hosts',
    'hostCallbacks',
    'ptys',
    'sockets',
    'queuedBytes',
    'pendingOperations',
    'dom',
  ])
    assert.equal(removed[key], 0, key)
  record({ races: 'passed', removed })
}
async function workday() {
  const started = Date.now()
  const end = started + duration
  const hours = Math.ceil(duration / 3600000)
  const matched = []
  const checks = []
  const stress = Array.from({ length: 8 }, (_, i) => 'labstress' + i)
  for (let hour = 1; hour <= hours; hour++) {
    const boundary = Math.min(end, started + hour * 3600000)
    for (const s of stress) measure('session', s, 800)
    const busy = stress.at(-1)
    for (let i = 1; i < 8; i++) change('new-window', '-d', '-t', '=' + busy + ':' + i)
    for (let i = 1; i < 4; i++) {
      change('split-window', '-h', '-d', '-t', '=' + busy + ':0')
      change('select-layout', '-t', '=' + busy + ':0', 'tiled')
    }
    const external = await until(() =>
      js('lab.state().windows.length===8 && lab.state().panes.length===4 && lab.state().ready'),
    )
    record({ hour, externalMs: external, loaded: await steady() })
    const repetitions = duration >= 3600000 ? 20 : 1
    const reserve = duration >= 3600000 ? 330000 : 13000
    let pass = 0
    do {
      for (const s of [...base, ...stress]) measure('switch', s, 350)
      change(
        'send-keys',
        '-t',
        '=' + busy + ':0.0',
        'for i in {1..500}; do echo LAB_LOAD_$i; done',
        'Enter',
      )
      measure('closeWindow', 7, 500)
      measure('window', 0, 500)
      measure('selectWindow', 0, 500)
      if (pass % 4 === 0) record({ hour, pass, loaded: await steady() })
      pass++
      await wait(Math.max(0, Math.min(150000, boundary - reserve - Date.now() - 9000)))
    } while (Date.now() < boundary - reserve)
    measure('switch', 'labalpha', 450)
    for (const s of stress) measure('detach', s, 180)
    for (const s of stress) remove(s)
    await wait(1600)
    await recover()
    timings.length = 0
    for (let j = 0; j < repetitions; j++) await round(600)
    const p95 = dist(timings.map((row) => row.stable))[1]
    matched.push(p95)
    const resources = await steady()
    assert.equal(resources.tabs, 4)
    const results = summarize()
    checks.push(results)
    record({ hour, pass, p95, matched: results, resources })
    await wait(Math.max(0, boundary - Date.now()))
  }
  const ratio = matched.at(-1) / matched[0]
  record({ elapsedSeconds: (Date.now() - started) / 1000, matched, ratio, final: await steady() })
  if (duration >= 8 * 3600000) {
    for (const result of checks) validate(result, 20)
    assert(ratio <= 1.2, 'p95 degraded over the workday')
  }
}

async function main() {
  console.log('Aggregate report ' + output)
  command('npm', ['--prefix', 'web', 'run', 'build'], {
    timeout: 120000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  command('go', ['build', '-trimpath', '-o', binary, './cmd/sentinel'], { timeout: 120000 })
  mkdirSync(env.TMUX_TMPDIR)
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  url = 'http://127.0.0.1:' + listener.address().port
  listener.close()
  await once(listener, 'close')
  for (const s of base) add(s)
  change('set-option', '-gw', 'automatic-rename', 'off')
  change('set-option', '-s', 'focus-events', 'on')
  change(
    'set-option',
    '-g',
    'default-command',
    'exec env PS1=LAB_READY /bin/bash --norc --noprofile -i',
  )
  const init =
    "localStorage.setItem('sentinel_sidebar_collapsed','1');localStorage.setItem('sentinel_tabs'," +
    JSON.stringify(JSON.stringify({ openTabs: base, activeSession: base[0] })) +
    ');\n'
  writeFileSync(root + '/init.js', init + readFileSync('scripts/tmux-tab-probe.js', 'utf8'))
  await start()
  await open()
  if (duration) await workday()
  else {
    await samples(Number(arg))
    await adversarial()
  }
}
async function cleanup() {
  for (const client of clients) disconnect(client)
  await stop()
  if (existsSync(expectedSocket) && sessions.size) {
    isolated()
    tm('kill-server')
  }
  rmSync(root, { recursive: true })
  record({ cleaned: true })
}
try {
  await main()
} finally {
  await cleanup()
}
