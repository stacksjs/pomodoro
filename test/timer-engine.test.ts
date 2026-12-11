import { describe, expect, it } from 'bun:test'
import {
  ambientSoundResource,
  applySettings,
  buildTrayMenu,
  clampInt,
  clampVolume,
  completionNotification,
  createInitialState,
  DEFAULT_SETTINGS,
  formatTime,
  pauseTimer,
  phaseAccent,
  phaseLabel,
  phaseSymbol,
  primaryActionLabel,
  progressRatio,
  resetTimer,
  ringDashArray,
  ringDashOffset,
  sanitizeSettings,
  scrubRemainingSeconds,
  selectPhase,
  skipPhase,
  startTimer,
  tickTimer,
  toggleTimer,
} from '../src/timer-engine'

describe('Pomodoro timer engine', () => {
  it('initializes with default 25-minute focus session', () => {
    const state = createInitialState()
    expect(state.phase).toBe('pomodoro')
    expect(state.status).toBe('stopped')
    expect(state.durationSeconds).toBe(1500)
    expect(state.remainingSeconds).toBe(1500)
    expect(formatTime(state.remainingSeconds)).toBe('25:00')
    expect(progressRatio(state)).toBe(1)
  })

  it('starts, ticks, pauses, resumes, and resets accurately', () => {
    let state = createInitialState({ standardTimer: 1 })
    expect(primaryActionLabel(state.status)).toBe('Start')

    state = toggleTimer(state)
    expect(state.status).toBe('running')
    expect(primaryActionLabel(state.status)).toBe('Pause')

    const tick1 = tickTimer(state)
    expect(tick1.completedPhase).toBeNull()
    expect(tick1.state.remainingSeconds).toBe(59)
    expect(formatTime(tick1.state.remainingSeconds)).toBe('00:59')

    const paused = pauseTimer(tick1.state)
    expect(paused.status).toBe('paused')
    expect(primaryActionLabel(paused.status)).toBe('Resume')
    expect(tickTimer(paused).state.remainingSeconds).toBe(59)

    const resumed = toggleTimer(paused)
    expect(resumed.status).toBe('running')

    const reset = resetTimer(resumed)
    expect(reset.status).toBe('stopped')
    expect(reset.remainingSeconds).toBe(60)
  })

  it('advances through focus -> short break -> long break cycles', () => {
    let state = createInitialState({
      standardTimer: 1,
      shortBreak: 1,
      longBreak: 2,
      cyclesBeforeLongBreak: 2,
      autoStartBreaks: false,
      autoStartPomodoros: true,
    })

    // First pomodoro finishes -> short break (stopped)
    state = { ...startTimer(state), remainingSeconds: 1 }
    const firstEnd = tickTimer(state)
    expect(firstEnd.completedPhase).toBe('pomodoro')
    expect(firstEnd.nextPhase).toBe('shortBreak')
    expect(firstEnd.state.phase).toBe('shortBreak')
    expect(firstEnd.state.status).toBe('stopped')
    expect(firstEnd.state.completedPomodoros).toBe(1)
    expect(firstEnd.state.todaySessions).toBe(1)

    // Short break finishes -> pomodoro (auto-started)
    state = { ...startTimer(firstEnd.state), remainingSeconds: 1 }
    const breakEnd = tickTimer(state)
    expect(breakEnd.completedPhase).toBe('shortBreak')
    expect(breakEnd.nextPhase).toBe('pomodoro')
    expect(breakEnd.state.phase).toBe('pomodoro')
    expect(breakEnd.state.status).toBe('running')

    // Second pomodoro finishes -> long break and resets cycle count
    state = { ...breakEnd.state, remainingSeconds: 1 }
    const secondEnd = tickTimer(state)
    expect(secondEnd.completedPhase).toBe('pomodoro')
    expect(secondEnd.nextPhase).toBe('longBreak')
    expect(secondEnd.state.phase).toBe('longBreak')
    expect(secondEnd.state.durationSeconds).toBe(120)
    expect(secondEnd.state.completedPomodoros).toBe(0)
    expect(secondEnd.state.todaySessions).toBe(2)
  })

  it('switches phases, skips phases, and scrubs remaining time cleanly', () => {
    let state = createInitialState()
    state = selectPhase(state, 'shortBreak')
    expect(state.phase).toBe('shortBreak')
    expect(state.remainingSeconds).toBe(300)
    expect(phaseLabel(state.phase)).toBe('Short Break')
    expect(phaseAccent(state.phase)).toBe('#10b981')

    state = selectPhase(state, 'longBreak')
    expect(state.phase).toBe('longBreak')
    expect(state.remainingSeconds).toBe(900)
    expect(phaseAccent(state.phase)).toBe('#3b82f6')

    state = scrubRemainingSeconds(state, 422)
    expect(state.remainingSeconds).toBe(420)
    expect(scrubRemainingSeconds(state, 5).remainingSeconds).toBe(60)
    expect(scrubRemainingSeconds(state, 9999).remainingSeconds).toBe(900)

    const skipped = skipPhase(state)
    expect(skipped.phase).toBe('pomodoro')
    expect(skipped.remainingSeconds).toBe(1500)
  })

  it('sanitizes settings and syncs stopped timer durations', () => {
    const sanitized = sanitizeSettings({
      standardTimer: 999,
      shortBreak: 0,
      longBreak: Number.NaN,
      cyclesBeforeLongBreak: 1,
      ambientVolume: 2.5,
      ambientSound: 'invalid' as never,
    })
    expect(sanitized.standardTimer).toBe(120)
    expect(sanitized.shortBreak).toBe(1)
    expect(sanitized.longBreak).toBe(DEFAULT_SETTINGS.longBreak)
    expect(sanitized.cyclesBeforeLongBreak).toBe(2)
    expect(sanitized.ambientVolume).toBe(1)
    expect(sanitized.ambientSound).toBe('none')

    const initial = createInitialState()
    const updated = applySettings(initial, { standardTimer: 30 })
    expect(updated.durationSeconds).toBe(1800)
    expect(updated.remainingSeconds).toBe(1800)

    // Running timer preserves active countdown while updating settings
    const running = startTimer(initial)
    const updatedWhileRunning = applySettings(running, { standardTimer: 45 })
    expect(updatedWhileRunning.settings.standardTimer).toBe(45)
    expect(updatedWhileRunning.durationSeconds).toBe(1500)
  })

  it('builds SVG ring dash metrics, ambient audio URLs, symbols, and tray menus', () => {
    const state = { durationSeconds: 100, remainingSeconds: 50 }
    expect(ringDashOffset(state, 200)).toBe(100)
    expect(ringDashArray(state, 200)).toBe('100 200')
    expect(ambientSoundResource('none')).toBeNull()
    expect(ambientSoundResource('heavy-rain')).toBe('bundle://sounds/heavy-rain.mp3')
    expect(phaseSymbol('pomodoro', 'stopped')).toBe('timer')
    expect(phaseSymbol('pomodoro', 'paused')).toBe('pause.circle')
    expect(phaseSymbol('shortBreak', 'running')).toBe('cup.and.saucer')
    expect(clampInt('12.6', 5, 1, 60)).toBe(13)
    expect(clampVolume(-0.2, 0.5)).toBe(0)

    const stoppedMenu = buildTrayMenu(createInitialState())
    expect(stoppedMenu[0]?.label).toBe('Start')

    const runningMenu = buildTrayMenu(startTimer(createInitialState()))
    expect(runningMenu[0]?.label).toBe('Pause')
    expect(runningMenu[1]?.label).toBe('Reset')

    const pausedMenu = buildTrayMenu(pauseTimer(startTimer(createInitialState())))
    expect(pausedMenu[0]?.label).toBe('Resume')

    expect(completionNotification('pomodoro', 'longBreak').body).toContain('long break')
    expect(completionNotification('shortBreak', 'pomodoro').title).toBe('Break Complete')
  })
})
