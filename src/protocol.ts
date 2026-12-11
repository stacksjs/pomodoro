import type { AmbientSoundId, PomodoroSettings, PomodoroState, TimerPhase } from './timer-engine'

export const STORAGE_KEY_SETTINGS = 'pomodoro.settings.v1'
export const STORAGE_KEY_STATE = 'pomodoro.state.v1'
export const STORAGE_KEY_TODAY = 'pomodoro.today.v1'
export const STATUS_ITEM_ID = 'pomodoro'

export interface LaunchAtLoginInfo {
  enabled: boolean
  status: string
  supported: boolean
  error?: string
}

export interface AppSnapshot {
  timer: PomodoroState
  launchAtLogin: LaunchAtLoginInfo
  detachedOpen: boolean
  version: string
}

export type ScreenAction =
  | { type: 'sync' }
  | { type: 'toggle' }
  | { type: 'reset' }
  | { type: 'skip' }
  | { type: 'selectPhase', phase: TimerPhase }
  | { type: 'scrub', seconds: number }
  | { type: 'updateSettings', patch: Partial<PomodoroSettings> }
  | { type: 'setAmbientSound', sound: AmbientSoundId }
  | { type: 'setAmbientVolume', volume: number }
  | { type: 'testAlarm' }
  | { type: 'setLaunchAtLogin', enabled: boolean }
  | { type: 'openWindow', target: 'timer' | 'settings' | 'about' | 'help' }
  | { type: 'resetDefaults' }
  | { type: 'quit' }

export type AppBroadcast = {
  type: 'snapshot'
  snapshot: AppSnapshot
}
