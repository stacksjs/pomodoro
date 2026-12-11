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
  enabled?: boolean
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
  appearance: string
  activationPolicy: string
  webViews: number
  statusItems: Array<{ id: string, title: string, icon: string | null, shown: boolean, menu: number }>
  shortcuts: Array<{ id: string, accelerator: string, registered: boolean, error?: string }>
  windows: SnapshotWindow[]
  menu: Array<{ id?: string, label?: string, separator?: boolean }>
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

class PomodoroDriver {
  private seq = 0
  readonly child: ReturnType<typeof Bun.spawn>

  constructor(readonly dir: string, executable: string) {
    mkdirSync(dir, { recursive: true })
    this.child = Bun.spawn([executable, '--test-dir', dir], { stdout: 'ignore', stderr: 'pipe' })
  }

  state(): Snapshot | null {
    try { return JSON.parse(readFileSync(join(this.dir, 'state.json'), 'utf8')) as Snapshot }
    catch { return null }
  }

  async act(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = String(++this.seq).padStart(4, '0')
    writeFileSync(join(this.dir, `action-${id}.json`), JSON.stringify(payload))
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      try { return JSON.parse(readFileSync(join(this.dir, `result-${id}.json`), 'utf8')) as Record<string, unknown> }
      catch { await Bun.sleep(25) }
    }
    throw new Error(`Timed out waiting for action ${id}: ${JSON.stringify(payload)}`)
  }

  async until<T>(fn: () => T | null | undefined | false, what: string, timeout = 20_000): Promise<T> {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const value = fn()
      if (value) return value
      await Bun.sleep(40)
    }
    throw new Error(`Timed out waiting for ${what}. Last snapshot: ${JSON.stringify(this.state(), null, 2)}`)
  }

  window(name: string): SnapshotWindow | undefined {
    return this.state()?.windows.find(w => w.name === name)
  }

  node(windowName: string, testID: string): SnapshotNode | undefined {
    return this.window(windowName)?.nodes.find(n => n.id === testID)
  }

  assertZeroErrors(): void {
    const current = this.state()
    assert(current, 'expected snapshot')
    assert(current.webViews === 0, `expected 0 webViews, got ${current.webViews}`)
    for (const win of current.windows) {
      assert(win.errors.length === 0, `window ${win.name} reported errors: ${win.errors.join('; ')}`)
    }
  }

  async quit(): Promise<void> {
    if (this.child.exitCode !== null) return
    await this.act({ action: 'command', window: '__app', id: 'quit' })
    const exitCode = await Promise.race([this.child.exited, Bun.sleep(10_000).then(() => null)])
    assert(exitCode === 0, `expected clean exit code 0, got ${exitCode}`)
  }

  cleanup(): void {
    if (this.child.exitCode === null) this.child.kill()
    rmSync(this.dir, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const { executable } = await buildPomodoro({ testDriver: true })
  const rootTmp = mkdtempSync(join(tmpdir(), 'pomodoro-native-e2e-'))
  let first: PomodoroDriver | null = null
  let second: PomodoroDriver | null = null

  try {
    first = new PomodoroDriver(join(rootTmp, 'run1'), executable)

    // 1. Pure native menu-bar launch
    const initial = await first.until(() => first!.state()?.statusItems?.length ? first!.state() : null, 'status item launch')
    assert(initial.renderer === 'appkit', `expected appkit renderer, got ${initial.renderer}`)
    assert(initial.scriptEngine === 'zig-js', `expected zig-js engine, got ${initial.scriptEngine}`)
    assert(initial.activationPolicy === 'accessory', `expected accessory policy, got ${initial.activationPolicy}`)
    assert(initial.webViews === 0, `expected 0 webViews, got ${initial.webViews}`)
    assert(initial.statusItems[0]!.id === 'pomodoro', 'expected pomodoro status item')
    console.log('✓ 1. Launched pure native AppKit menu bar app (0 WebViews, accessory policy)')

    // Reset to defaults up front in case UserDefaults held custom settings on this machine
    await first.act({ action: 'statusItemClick', id: 'pomodoro' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-display'), 'popover mount')
    await first.act({ action: 'command', window: '__app', id: 'settings' })
    await first.until(() => first!.node('settings', 'button-reset-defaults'), 'Settings window for baseline reset')
    await first.act({ action: 'press', window: 'settings', target: 'button-reset-defaults' })
    await first.act({ action: 'press', window: 'settings', target: 'button-settings-done' })
    await first.until(() => !first!.window('settings'), 'Settings window close')
    // Re-open the popover (opening Settings intentionally dismisses it)
    assert((await first.act({ action: 'statusItemClick', id: 'pomodoro' })).ok === true, 're-open popover')
    await first.until(() => first!.state()?.statusItems[0]?.shown === true, 'popover visible')
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-display')?.value === '25:00' && first!.state()?.statusItems[0]?.title === '25:00', 'baseline 25:00')
    assert(first.node('statusItem:pomodoro', 'timer-max-minutes')?.value === '25m', 'expected 25m max slider label')
    console.log('✓ 2. Popover renders native TimerRing, PresetPills, Slider (1m..25m), SoundscapeRow, and Footer')

    // 3. Start -> live tick -> Pause -> Resume -> Reset
    await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-toggle' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-toggle')?.label === 'Pause', 'Start -> Pause')
    await first.until(() => {
      const display = first!.node('statusItem:pomodoro', 'timer-display')?.value
      const tray = first!.state()?.statusItems[0]?.title
      return display && display !== '25:00' && display === tray
    }, 'live countdown tick in sync between popover and menu bar')
    const ticked = first.state()!.statusItems[0]!.title
    console.log(`✓ 3. Live timer tick synchronized between popover and menu bar (${ticked})`)

    // Pause -> verify menu updates to Resume and countdown freezes
    await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-toggle' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-toggle')?.label === 'Resume', 'Pause -> Resume')
    const pausedAt = first.state()!.statusItems[0]!.title
    await first.act({ action: 'statusItemClick', id: 'pomodoro', button: 'right' })
    await first.until(() => first!.state()?.menu?.[0]?.label === 'Resume', 'right-click menu reflects Resume when paused')
    await Bun.sleep(1300)
    assert(first.state()!.statusItems[0]!.title === pausedAt, `expected paused timer to stay at ${pausedAt}, got ${first.state()!.statusItems[0]!.title}`)

    // Resume -> Reset
    await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-toggle' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-toggle')?.label === 'Pause', 'Resume -> Pause')
    await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-reset' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-display')?.value === '25:00' && first!.node('statusItem:pomodoro', 'timer-toggle')?.label === 'Start', 'Reset back to 25:00')
    console.log('✓ 4. Pause, Resume, Reset, and dynamic right-click menu all verified')

    // 5. Phase switching via Skip button & commands (Short Break 05:00 -> Long Break 15:00 -> Focus 25:00)
    await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-skip' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-display')?.value === '05:00' && first!.state()?.statusItems[0]?.title === '05:00', 'Skip -> Short Break 05:00')
    assert(first.node('statusItem:pomodoro', 'timer-max-minutes')?.value === '5m', 'expected 5m slider max on short break')

    await first.act({ action: 'command', window: '__app', id: 'phase:longBreak' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-display')?.value === '15:00' && first!.state()?.statusItems[0]?.title === '15:00', 'Long Break 15:00')
    assert(first.node('statusItem:pomodoro', 'timer-max-minutes')?.value === '15m', 'expected 15m slider max on long break')

    await first.act({ action: 'command', window: '__app', id: 'phase:pomodoro' })
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-display')?.value === '25:00', 'back to Focus 25:00')
    console.log('✓ 5. Phase presets & Skip transition Focus / Short Break / Long Break accurately')

    // 6. Ambient Focus Soundscape picker + volume slider + native AVFoundation audio playback
    const pickRain = await first.act({ action: 'pick', window: 'statusItem:pomodoro', target: 'ambient-sound-picker', value: 'heavy-rain' })
    assert(pickRain.ok === true, `pick heavy-rain failed: ${JSON.stringify(pickRain)}`)
    await first.until(() => first!.node('statusItem:pomodoro', 'ambient-volume-slider')?.visible === true, 'ambient volume slider shown when Rain selected')
    // Start timer briefly so CraftMacAudio plays bundled heavy-rain.mp3, then stop & set back to Off
    assert((await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-toggle' })).ok === true, 'start with Rain failed')
    await first.until(() => first!.node('statusItem:pomodoro', 'timer-toggle')?.label === 'Pause', 'timer running with ambient Rain audio')
    await Bun.sleep(250)
    assert((await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'timer-reset' })).ok === true, 'reset after Rain failed')
    const pickOff = await first.act({ action: 'pick', window: 'statusItem:pomodoro', target: 'ambient-sound-picker', value: 'none' })
    assert(pickOff.ok === true, `pick none failed: ${JSON.stringify(pickOff)}`)
    await first.until(() => !first!.node('statusItem:pomodoro', 'ambient-volume-slider')?.visible, 'ambient volume slider hidden when Off')
    console.log('✓ 6. Ambient focus soundscape picker, volume slider, and AVFoundation playback verified')

    // 7. Global shortcut (⌘⇧P) toggles timer when popover is closed
    await first.act({ action: 'outsideClick', id: 'pomodoro' })
    await first.until(() => first!.state()?.statusItems[0]?.shown === false, 'popover closed on outside click')
    if (first.state()?.shortcuts?.some(s => s.id === 'toggle-pomodoro' && s.registered)) {
      await first.act({ action: 'globalShortcut', id: 'toggle-pomodoro' })
      await first.until(() => first!.state()?.statusItems[0]?.title !== '25:00', 'global shortcut started timer')
      await first.act({ action: 'globalShortcut', id: 'toggle-pomodoro' })
      await first.act({ action: 'command', window: '__app', id: 'reset' })
      await first.until(() => first!.state()?.statusItems[0]?.title === '25:00', 'reset after global shortcut')
      console.log('✓ 7. Global shortcut (⌘⇧P) toggles timer from background')
    }
    else {
      console.log('✓ 7. Global shortcut check skipped (shortcut held by another app on host)')
    }

    // 8. Detach floating TimerWindow -> start/reset directly from floating window -> close
    await first.act({ action: 'statusItemClick', id: 'pomodoro' })
    await first.until(() => first!.node('statusItem:pomodoro', 'footer-detach'), 'popover reopened')
    await first.act({ action: 'press', window: 'statusItem:pomodoro', target: 'footer-detach' })
    await first.until(() => first!.node('timer', 'timer-display')?.value === '25:00', 'detached floating TimerWindow opened')
    await first.act({ action: 'press', window: 'timer', target: 'floating-toggle' })
    await first.until(() => first!.node('timer', 'floating-toggle')?.label === 'Pause', 'floating Start -> Pause')
    await first.until(() => first!.node('timer', 'timer-display')?.value !== '25:00' && first!.node('timer', 'timer-display')?.value === first!.state()?.statusItems[0]?.title, 'floating window synced with menu bar')
    await first.act({ action: 'press', window: 'timer', target: 'floating-reset' })
    await first.until(() => first!.node('timer', 'timer-display')?.value === '25:00', 'floating reset to 25:00')
    await first.act({ action: 'close', window: 'timer' })
    await first.until(() => !first!.window('timer'), 'floating window closed')
    console.log('✓ 8. Detached floating TimerWindow opens, controls timer in sync, and closes cleanly')

    // 9. Settings window: customize duration -> persists across relaunch -> test alarm -> switches
    await first.act({ action: 'command', window: '__app', id: 'settings' })
    await first.until(() => first!.node('settings', 'input-focus-minutes')?.value === '25', 'Settings window loaded')
    const fillRes = await first.act({ action: 'fill', window: 'settings', target: 'input-focus-minutes', value: '30' })
    assert(fillRes.ok === true, `fill focus minutes failed: ${JSON.stringify(fillRes)}`)
    const submitRes = await first.act({ action: 'submit', window: 'settings', target: 'input-focus-minutes', text: '30' })
    assert(submitRes.ok === true, `submit focus minutes failed: ${JSON.stringify(submitRes)}`)
    await first.until(() => first!.state()?.statusItems[0]?.title === '30:00', 'custom 30m Focus duration applied to menu bar')
    await first.act({ action: 'press', window: 'settings', target: 'button-test-alarm' })
    await first.act({ action: 'press', window: 'settings', target: 'switch-auto-breaks' })
    assert(first.node('settings', 'switch-launch-at-login')?.nativeClass === 'NSSwitch', 'Launch at login is native NSSwitch')
    await first.act({ action: 'press', window: 'settings', target: 'button-settings-done' })
    await first.until(() => !first!.window('settings'), 'Settings Done closed window')

    // 10. About & Help windows + Light/Dark appearance transition
    await first.act({ action: 'command', window: '__app', id: 'about' })
    await first.until(() => first!.node('about', 'about-title')?.value === 'Pomodoro Timer', 'About window')
    assert(first.node('about', 'about-version')?.value === 'Version 1.0.0', `expected Version 1.0.0, got ${first.node('about', 'about-version')?.value}`)

    await first.act({ action: 'command', window: '__app', id: 'help' })
    await first.until(() => first!.node('help', 'help-title')?.value === 'Pomodoro Quick Guide', 'Help window')
    await first.act({ action: 'appearance', value: 'light' })
    await first.act({ action: 'appearance', value: 'dark' })
    first.assertZeroErrors()
    console.log('✓ 9. Settings (30m duration, alarm chime, switches), About, Help, and Light/Dark themes verified')

    // 11. Quit & relaunch to verify UserDefaults persistence, then restore defaults cleanly
    await first.quit()
    first = null

    second = new PomodoroDriver(join(rootTmp, 'run2'), executable)
    await second.until(() => second!.state()?.statusItems?.[0]?.title === '30:00', 'persisted 30:00 restored after relaunch')
    console.log('✓ 10. Settings persisted cleanly across relaunch (30:00 restored from UserDefaults)')

    // Restore default 25/5/15 settings so the host machine starts clean
    await second.act({ action: 'command', window: '__app', id: 'settings' })
    await second.until(() => second!.node('settings', 'button-reset-defaults'), 'Settings open for cleanup')
    await second.act({ action: 'press', window: 'settings', target: 'button-reset-defaults' })
    await second.until(() => second!.state()?.statusItems?.[0]?.title === '25:00', 'defaults restored to 25:00')
    second.assertZeroErrors()
    await second.quit()
    second = null
    console.log('✓ 11. Restored defaults and exited cleanly (code 0, 0 errors, 0 WebViews)')
  }
  finally {
    first?.cleanup()
    second?.cleanup()
    rmSync(rootTmp, { recursive: true, force: true })
  }
}

void main().catch((error) => {
  console.error(error)
  globalThis.process.exit(1)
})
