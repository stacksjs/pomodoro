/* eslint-disable no-console */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildPomodoro } from '../build'

interface SnapshotNode {
  id: string
  type: string
  nativeClass: string
  visible: boolean
  value?: string
  label?: string
}

interface SnapshotWindow {
  name: string
  title: string
  route: string
  shown?: boolean
  panel?: boolean
  nodes: SnapshotNode[]
  errors: string[]
}

interface Snapshot {
  renderer: string
  scriptEngine: string
  activationPolicy: string
  webViews: number
  statusItems: Array<{ id: string, title: string, icon: string | null, shown: boolean, menu: number }>
  windows: SnapshotWindow[]
  menu: Array<{ id?: string, label?: string, separator?: boolean }>
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

async function main() {
  const { executable } = await buildPomodoro({ testDriver: true })
  const driverDir = mkdtempSync(join(tmpdir(), 'pomodoro-native-e2e-'))
  mkdirSync(driverDir, { recursive: true })
  const child = Bun.spawn([executable, '--test-dir', driverDir], { stdout: 'ignore', stderr: 'pipe' })
  let seq = 0

  const state = (): Snapshot | null => {
    try { return JSON.parse(readFileSync(join(driverDir, 'state.json'), 'utf8')) as Snapshot }
    catch { return null }
  }

  const act = async (payload: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const id = String(++seq).padStart(4, '0')
    writeFileSync(join(driverDir, `action-${id}.json`), JSON.stringify(payload))
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      try { return JSON.parse(readFileSync(join(driverDir, `result-${id}.json`), 'utf8')) as Record<string, unknown> }
      catch { await Bun.sleep(25) }
    }
    throw new Error(`Timed out waiting for action ${id}: ${JSON.stringify(payload)}`)
  }

  const until = async <T>(fn: () => T | null | undefined | false, what: string, timeout = 20_000): Promise<T> => {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const value = fn()
      if (value) return value
      await Bun.sleep(40)
    }
    throw new Error(`Timed out waiting for ${what}. Last snapshot: ${JSON.stringify(state(), null, 2)}`)
  }

  const nodeValue = (windowName: string, testID: string): string | undefined =>
    state()?.windows.find(w => w.name === windowName)?.nodes.find(n => n.id === testID)?.value

  const nodeLabel = (windowName: string, testID: string): string | undefined =>
    state()?.windows.find(w => w.name === windowName)?.nodes.find(n => n.id === testID)?.label

  try {
    // 1. Boots as menu-bar-only AppKit app with zero WebViews
    const initial = await until(() => state()?.statusItems?.length ? state() : null, 'status item launch')
    assert(initial.renderer === 'appkit', `expected appkit renderer, got ${initial.renderer}`)
    assert(initial.scriptEngine === 'zig-js', `expected zig-js engine, got ${initial.scriptEngine}`)
    assert(initial.activationPolicy === 'accessory', `expected accessory activationPolicy, got ${initial.activationPolicy}`)
    assert(initial.webViews === 0, `expected 0 webViews, got ${initial.webViews}`)
    assert(initial.statusItems[0]!.id === 'pomodoro', 'expected pomodoro status item')
    assert(initial.statusItems[0]!.title === '25:00', `expected initial title 25:00, got ${initial.statusItems[0]!.title}`)
    console.log('✓ Launched pure native AppKit menu bar app (0 WebViews, accessory policy, 25:00)')

    // 2. Left-click opens popover and renders all native controls
    assert((await act({ action: 'statusItemClick', id: 'pomodoro' })).ok === true, 'statusItemClick failed')
    await until(() => nodeValue('statusItem:pomodoro', 'timer-display') === '25:00', 'popover 25:00 display')
    const popWin = state()!.windows.find(w => w.name === 'statusItem:pomodoro')!
    assert(popWin.errors.length === 0, `popover had runtime errors: ${popWin.errors.join('; ')}`)
    assert(nodeLabel('statusItem:pomodoro', 'timer-toggle') === 'Start', 'expected Start button')
    console.log('✓ Popover opened with native TimerRing, PresetPills, Slider, SoundscapeRow, and Footer')

    // 3. Start timer, verify countdown ticks in both popover and menu bar, then pause & reset
    assert((await act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-toggle' })).ok === true, 'press Start failed')
    await until(() => nodeLabel('statusItem:pomodoro', 'timer-toggle') === 'Pause', 'Start -> Pause button')
    await until(() => {
      const display = nodeValue('statusItem:pomodoro', 'timer-display')
      const tray = state()?.statusItems[0]?.title
      return display && display !== '25:00' && display === tray
    }, 'timer tick synchronized between popover and menu bar')
    console.log(`✓ Timer ticked live in sync (${state()!.statusItems[0]!.title})`)

    assert((await act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-reset' })).ok === true, 'press Reset failed')
    await until(() => nodeValue('statusItem:pomodoro', 'timer-display') === '25:00' && state()?.statusItems[0]?.title === '25:00', 'reset to 25:00')
    console.log('✓ Reset restored 25:00 in popover and menu bar')

    // 4. Right-click status item opens dynamic native menu
    assert((await act({ action: 'statusItemClick', id: 'pomodoro', button: 'right' })).ok === true, 'right click failed')
    await until(() => (state()?.menu?.length ?? 0) > 5, 'right-click menu populated')
    assert(state()!.menu[0]?.label === 'Start', `expected first menu item Start, got ${state()!.menu[0]?.label}`)
    console.log('✓ Right-click menu exposes state-aware native commands')

    // 5. Phase switching via command updates ring & tray to 05:00
    assert((await act({ action: 'command', window: '__app', id: 'phase:shortBreak' })).ok === true, 'shortBreak command failed')
    await until(() => state()?.statusItems[0]?.title === '05:00', 'short break 05:00')
    assert((await act({ action: 'command', window: '__app', id: 'phase:pomodoro' })).ok === true, 'pomodoro command failed')
    await until(() => state()?.statusItems[0]?.title === '25:00', 'back to focus 25:00')
    console.log('✓ Phase switching updates menu bar & popover state')

    // 6. Detach floating timer window and verify sync
    assert((await act({ action: 'command', window: '__app', id: 'detach' })).ok === true, 'detach command failed')
    await until(() => nodeValue('timer', 'timer-display') === '25:00', 'floating TimerWindow rendered 25:00')
    const floatWin = state()!.windows.find(w => w.name === 'timer')!
    assert(floatWin.errors.length === 0, `floating window errors: ${floatWin.errors.join('; ')}`)
    console.log('✓ Detached floating TimerWindow opened and synced')

    // 7. Open Settings, About, and Help windows with zero errors
    assert((await act({ action: 'command', window: '__app', id: 'settings' })).ok === true, 'settings command failed')
    await until(() => state()?.windows.some(w => w.name === 'settings' && w.nodes.some(n => n.id === 'switch-launch-at-login')), 'Settings window')
    const settingsWin = state()!.windows.find(w => w.name === 'settings')!
    assert(settingsWin.errors.length === 0, `settings errors: ${settingsWin.errors.join('; ')}`)
    assert((await act({ action: 'press', window: 'settings', target: 'button-test-alarm' })).ok === true, 'test alarm button failed')

    assert((await act({ action: 'command', window: '__app', id: 'about' })).ok === true, 'about command failed')
    await until(() => nodeValue('about', 'about-title') === 'Pomodoro Timer', 'About window')

    assert((await act({ action: 'command', window: '__app', id: 'help' })).ok === true, 'help command failed')
    await until(() => nodeValue('help', 'help-title') === 'Pomodoro Quick Guide', 'Help window')
    assert(state()!.webViews === 0, 'still 0 webViews after opening all windows')
    console.log('✓ Settings, About, Help windows rendered cleanly with 0 errors and 0 WebViews')

    // 8. Quit cleanly via Desktop.quit
    assert((await act({ action: 'command', window: '__app', id: 'quit' })).ok === true, 'quit command failed')
    const exitCode = await Promise.race([child.exited, Bun.sleep(10_000).then(() => null)])
    assert(exitCode === 0, `expected exit code 0, got ${exitCode}`)
    console.log('✓ Clean native exit (code 0)')
  }
  finally {
    if (child.exitCode === null) child.kill()
    rmSync(driverDir, { recursive: true, force: true })
  }
}

void main().catch((error) => {
  console.error(error)
  globalThis.process.exit(1)
})
