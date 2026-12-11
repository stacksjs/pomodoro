export type TimerPhase = 'pomodoro' | 'shortBreak' | 'longBreak'
export type TimerStatus = 'stopped' | 'running' | 'paused'
export type AmbientSoundId = 'none' | 'heavy-rain' | 'forest' | 'fire' | 'river' | 'waves' | 'waterfall'

export interface AmbientSoundOption {
  id: AmbientSoundId
  label: string
  symbol: string
  resource: string | null
}

export const AMBIENT_SOUNDS: AmbientSoundOption[] = [
  { id: 'none', label: 'Off', symbol: 'speaker.slash', resource: null },
  { id: 'heavy-rain', label: 'Rain', symbol: 'cloud.rain.fill', resource: 'bundle://sounds/heavy-rain.mp3' },
  { id: 'forest', label: 'Forest', symbol: 'leaf.fill', resource: 'bundle://sounds/forest.mp3' },
  { id: 'fire', label: 'Fireplace', symbol: 'flame.fill', resource: 'bundle://sounds/fire.mp3' },
  { id: 'river', label: 'River', symbol: 'water.waves', resource: 'bundle://sounds/river.mp3' },
  { id: 'waves', label: 'Ocean Waves', symbol: 'wind', resource: 'bundle://sounds/waves.mp3' },
  { id: 'waterfall', label: 'Waterfall', symbol: 'drop.fill', resource: 'bundle://sounds/waterfall.mp3' },
]

export const ALARM_SOUND_URL = 'bundle://sounds/alarm.mp3'

export interface PomodoroSettings {
  standardTimer: number
  shortBreak: number
  longBreak: number
  cyclesBeforeLongBreak: number
  autoStartBreaks: boolean
  autoStartPomodoros: boolean
  playAlarmSound: boolean
  showNotifications: boolean
  ambientSound: AmbientSoundId
  ambientVolume: number
}

export const DEFAULT_SETTINGS: PomodoroSettings = {
  standardTimer: 25,
  shortBreak: 5,
  longBreak: 15,
  cyclesBeforeLongBreak: 4,
  autoStartBreaks: false,
  autoStartPomodoros: false,
  playAlarmSound: true,
  showNotifications: true,
  ambientSound: 'none',
  ambientVolume: 0.45,
}

export interface PomodoroState {
  phase: TimerPhase
  status: TimerStatus
  durationSeconds: number
  remainingSeconds: number
  completedPomodoros: number
  todaySessions: number
  settings: PomodoroSettings
}

export interface TickResult {
  state: PomodoroState
  completedPhase: TimerPhase | null
  nextPhase: TimerPhase | null
}

export interface TrayMenuEntry {
  id?: string
  label?: string
  shortcut?: string
  separator?: boolean
  disabled?: boolean
  checked?: boolean
  icon?: string
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function clampVolume(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100
}

export function isAmbientSoundId(value: unknown): value is AmbientSoundId {
  return typeof value === 'string' && AMBIENT_SOUNDS.some(option => option.id === value)
}

export function sanitizeSettings(raw: Partial<PomodoroSettings> | null | undefined): PomodoroSettings {
  const input = raw ?? {}
  return {
    standardTimer: clampInt(input.standardTimer, DEFAULT_SETTINGS.standardTimer, 1, 120),
    shortBreak: clampInt(input.shortBreak, DEFAULT_SETTINGS.shortBreak, 1, 60),
    longBreak: clampInt(input.longBreak, DEFAULT_SETTINGS.longBreak, 1, 60),
    cyclesBeforeLongBreak: clampInt(input.cyclesBeforeLongBreak, DEFAULT_SETTINGS.cyclesBeforeLongBreak, 2, 8),
    autoStartBreaks: typeof input.autoStartBreaks === 'boolean' ? input.autoStartBreaks : DEFAULT_SETTINGS.autoStartBreaks,
    autoStartPomodoros: typeof input.autoStartPomodoros === 'boolean' ? input.autoStartPomodoros : DEFAULT_SETTINGS.autoStartPomodoros,
    playAlarmSound: typeof input.playAlarmSound === 'boolean' ? input.playAlarmSound : DEFAULT_SETTINGS.playAlarmSound,
    showNotifications: typeof input.showNotifications === 'boolean' ? input.showNotifications : DEFAULT_SETTINGS.showNotifications,
    ambientSound: isAmbientSoundId(input.ambientSound) ? input.ambientSound : DEFAULT_SETTINGS.ambientSound,
    ambientVolume: clampVolume(input.ambientVolume, DEFAULT_SETTINGS.ambientVolume),
  }
}

export function phaseMinutes(phase: TimerPhase, settings: PomodoroSettings): number {
  if (phase === 'pomodoro') return settings.standardTimer
  if (phase === 'shortBreak') return settings.shortBreak
  return settings.longBreak
}

export function phaseLabel(phase: TimerPhase): string {
  if (phase === 'pomodoro') return 'Focus'
  if (phase === 'shortBreak') return 'Short Break'
  return 'Long Break'
}

export function phaseAccent(phase: TimerPhase): string {
  if (phase === 'pomodoro') return '#ef4444'
  if (phase === 'shortBreak') return '#10b981'
  return '#3b82f6'
}

export function phaseSymbol(phase: TimerPhase, status: TimerStatus): string {
  if (status === 'paused') return 'pause.circle'
  if (phase === 'pomodoro') return 'timer'
  if (phase === 'shortBreak') return 'cup.and.saucer'
  return 'sparkles'
}

export function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function progressRatio(state: Pick<PomodoroState, 'durationSeconds' | 'remainingSeconds'>): number {
  if (state.durationSeconds <= 0) return 0
  return Math.min(1, Math.max(0, state.remainingSeconds / state.durationSeconds))
}

export function ringDashOffset(state: Pick<PomodoroState, 'durationSeconds' | 'remainingSeconds'>, circumference: number): number {
  return Math.round((1 - progressRatio(state)) * circumference * 100) / 100
}

export function ringDashArray(state: Pick<PomodoroState, 'durationSeconds' | 'remainingSeconds'>, circumference: number): string {
  const filled = Math.round(progressRatio(state) * circumference * 100) / 100
  return `${filled} ${Math.round(circumference * 100) / 100}`
}

export function createInitialState(settingsInput?: Partial<PomodoroSettings>, todaySessions = 0): PomodoroState {
  const settings = sanitizeSettings(settingsInput)
  const durationSeconds = settings.standardTimer * 60
  return {
    phase: 'pomodoro',
    status: 'stopped',
    durationSeconds,
    remainingSeconds: durationSeconds,
    completedPomodoros: 0,
    todaySessions: Math.max(0, Math.floor(todaySessions)),
    settings,
  }
}

export function startTimer(state: PomodoroState): PomodoroState {
  const remainingSeconds = state.remainingSeconds > 0 ? state.remainingSeconds : state.durationSeconds
  return { ...state, status: 'running', remainingSeconds }
}

export function pauseTimer(state: PomodoroState): PomodoroState {
  if (state.status !== 'running') return state
  return { ...state, status: 'paused' }
}

export function toggleTimer(state: PomodoroState): PomodoroState {
  return state.status === 'running' ? pauseTimer(state) : startTimer(state)
}

export function resetTimer(state: PomodoroState): PomodoroState {
  const durationSeconds = phaseMinutes(state.phase, state.settings) * 60
  return {
    ...state,
    status: 'stopped',
    durationSeconds,
    remainingSeconds: durationSeconds,
  }
}

export function selectPhase(state: PomodoroState, phase: TimerPhase): PomodoroState {
  const durationSeconds = phaseMinutes(phase, state.settings) * 60
  return {
    ...state,
    phase,
    status: 'stopped',
    durationSeconds,
    remainingSeconds: durationSeconds,
  }
}

export function scrubRemainingSeconds(state: PomodoroState, seconds: number): PomodoroState {
  const clamped = Math.min(state.durationSeconds, Math.max(60, Math.round(seconds / 60) * 60))
  return {
    ...state,
    remainingSeconds: clamped,
  }
}

export function nextPhaseFor(state: PomodoroState): { nextPhase: TimerPhase, completedPomodoros: number } {
  if (state.phase === 'pomodoro') {
    const completed = state.completedPomodoros + 1
    const isLongBreak = completed >= state.settings.cyclesBeforeLongBreak
    return {
      nextPhase: isLongBreak ? 'longBreak' : 'shortBreak',
      completedPomodoros: isLongBreak ? 0 : completed,
    }
  }
  return {
    nextPhase: 'pomodoro',
    completedPomodoros: state.completedPomodoros,
  }
}

export function skipPhase(state: PomodoroState): PomodoroState {
  const { nextPhase, completedPomodoros } = nextPhaseFor(state)
  const durationSeconds = phaseMinutes(nextPhase, state.settings) * 60
  return {
    ...state,
    phase: nextPhase,
    status: 'stopped',
    durationSeconds,
    remainingSeconds: durationSeconds,
    completedPomodoros,
  }
}

export function tickTimer(state: PomodoroState): TickResult {
  if (state.status !== 'running') {
    return { state, completedPhase: null, nextPhase: null }
  }
  if (state.remainingSeconds > 1) {
    return {
      state: { ...state, remainingSeconds: state.remainingSeconds - 1 },
      completedPhase: null,
      nextPhase: null,
    }
  }
  const completedPhase = state.phase
  const { nextPhase, completedPomodoros } = nextPhaseFor(state)
  const nextDuration = phaseMinutes(nextPhase, state.settings) * 60
  const autoStart = nextPhase === 'pomodoro' ? state.settings.autoStartPomodoros : state.settings.autoStartBreaks
  return {
    state: {
      ...state,
      phase: nextPhase,
      status: autoStart ? 'running' : 'stopped',
      durationSeconds: nextDuration,
      remainingSeconds: nextDuration,
      completedPomodoros,
      todaySessions: completedPhase === 'pomodoro' ? state.todaySessions + 1 : state.todaySessions,
    },
    completedPhase,
    nextPhase,
  }
}

export function applySettings(state: PomodoroState, patch: Partial<PomodoroSettings>): PomodoroState {
  const nextSettings = sanitizeSettings({ ...state.settings, ...patch })
  const newPhaseDuration = phaseMinutes(state.phase, nextSettings) * 60
  const shouldSyncDuration = state.status === 'stopped' && newPhaseDuration !== state.durationSeconds
  return {
    ...state,
    settings: nextSettings,
    durationSeconds: shouldSyncDuration ? newPhaseDuration : state.durationSeconds,
    remainingSeconds: shouldSyncDuration ? newPhaseDuration : state.remainingSeconds,
  }
}

export function ambientSoundResource(id: AmbientSoundId): string | null {
  return AMBIENT_SOUNDS.find(option => option.id === id)?.resource ?? null
}

export function primaryActionLabel(status: TimerStatus): string {
  if (status === 'running') return 'Pause'
  if (status === 'paused') return 'Resume'
  return 'Start'
}

export function completionNotification(completedPhase: TimerPhase, nextPhase: TimerPhase): { title: string, body: string } {
  if (completedPhase === 'pomodoro') {
    return {
      title: 'Focus Session Complete',
      body: nextPhase === 'longBreak' ? 'Great work! Time for a long break.' : 'Nice job! Take a short break.',
    }
  }
  return {
    title: 'Break Complete',
    body: 'Ready to start your next focus session?',
  }
}

export function buildTrayMenu(state: PomodoroState): TrayMenuEntry[] {
  const items: TrayMenuEntry[] = []
  if (state.status === 'running') {
    items.push({ id: 'toggle', label: 'Pause', shortcut: 'p', icon: 'pause.fill' })
    items.push({ id: 'reset', label: 'Reset', shortcut: '0', icon: 'arrow.counterclockwise' })
  }
  else if (state.status === 'paused') {
    items.push({ id: 'toggle', label: 'Resume', shortcut: 'r', icon: 'play.fill' })
    items.push({ id: 'reset', label: 'Reset', shortcut: '0', icon: 'arrow.counterclockwise' })
  }
  else {
    items.push({ id: 'toggle', label: 'Start', shortcut: 's', icon: 'play.fill' })
  }
  items.push({ id: 'skip', label: 'Skip Phase', icon: 'forward.end' })
  items.push({ separator: true })
  items.push({ id: 'phase:pomodoro', label: `Focus (${state.settings.standardTimer}m)`, checked: state.phase === 'pomodoro' })
  items.push({ id: 'phase:shortBreak', label: `Short Break (${state.settings.shortBreak}m)`, checked: state.phase === 'shortBreak' })
  items.push({ id: 'phase:longBreak', label: `Long Break (${state.settings.longBreak}m)`, checked: state.phase === 'longBreak' })
  items.push({ separator: true })
  items.push({ id: 'detach', label: 'Detach Timer', icon: 'macwindow.on.rectangle' })
  items.push({ id: 'settings', label: 'Settings…', shortcut: ',', icon: 'gearshape' })
  items.push({ id: 'about', label: 'About Pomodoro', icon: 'info.circle' })
  items.push({ id: 'help', label: 'Help', icon: 'questionmark.circle' })
  items.push({ separator: true })
  items.push({ id: 'quit', label: 'Quit Pomodoro', shortcut: 'q' })
  return items
}
