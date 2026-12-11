import type { NativeCraft, NativeSound } from '@stacksjs/stx/native'
import type { AppSnapshot, LaunchAtLoginInfo, ScreenAction } from './protocol'
import { STATUS_ITEM_ID, STORAGE_KEY_SETTINGS, STORAGE_KEY_STATE, STORAGE_KEY_TODAY } from './protocol'
import {
  ALARM_SOUND_URL,
  ambientSoundResource,
  applySettings,
  buildTrayMenu,
  completionNotification,
  createInitialState,
  DEFAULT_SETTINGS,
  formatTime,
  phaseLabel,
  phaseSymbol,
  resetTimer,
  scrubRemainingSeconds,
  selectPhase,
  skipPhase,
  tickTimer,
  toggleTimer,
  type AmbientSoundId,
  type PomodoroSettings,
  type PomodoroState,
} from './timer-engine'

interface TodayCounter {
  date: string
  count: number
}

function todayKey(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export default function pomodoroApp(craft: NativeCraft): () => void {
  const savedSettings = craft.storage?.getSync?.(STORAGE_KEY_SETTINGS) as Partial<PomodoroSettings> | null | undefined
  const savedToday = craft.storage?.getSync?.(STORAGE_KEY_TODAY) as TodayCounter | null | undefined
  const initialSessions = savedToday?.date === todayKey() ? savedToday.count : 0

  let timerState: PomodoroState = createInitialState(savedSettings ?? undefined, initialSessions)
  let launchAtLogin: LaunchAtLoginInfo = { enabled: false, status: 'notRegistered', supported: true }
  let detachedOpen = false
  let ambientHandle: NativeSound | null = null
  let activeAmbientId: AmbientSoundId = 'none'
  let tickHandle: ReturnType<typeof setInterval> | null = null

  function snapshot(): AppSnapshot {
    return {
      timer: timerState,
      launchAtLogin,
      detachedOpen,
      version: craft.app?.version || '1.0.0',
    }
  }

  function persist(): void {
    craft.storage?.setSync?.(STORAGE_KEY_SETTINGS, timerState.settings)
    craft.storage?.setSync?.(STORAGE_KEY_TODAY, { date: todayKey(), count: timerState.todaySessions })
    craft.storage?.setSync?.(STORAGE_KEY_STATE, snapshot())
  }

  function syncStatusItem(): void {
    const title = formatTime(timerState.remainingSeconds)
    const icon = phaseSymbol(timerState.phase, timerState.status)
    const tooltip = `Pomodoro — ${phaseLabel(timerState.phase)} (${title})`
    craft.desktop?.statusItem?.update({
      id: STATUS_ITEM_ID,
      title,
      monospacedDigits: true,
      icon,
      tooltip,
      menu: buildTrayMenu(timerState),
    }).catch(() => {})
  }

  function broadcast(): void {
    persist()
    syncStatusItem()
    craft.desktop?.post({ type: 'snapshot', snapshot: snapshot() }).catch(() => {})
  }

  async function syncAmbientAudio(): Promise<void> {
    if (!craft.audio) return
    const desired: AmbientSoundId = timerState.status === 'running' ? timerState.settings.ambientSound : 'none'
    const resource = ambientSoundResource(desired)

    if (!resource || desired === 'none') {
      if (ambientHandle) {
        const handle = ambientHandle
        ambientHandle = null
        activeAmbientId = 'none'
        await handle.stop({ fadeOut: 0.4 }).catch(() => {})
      }
      return
    }

    if (ambientHandle && activeAmbientId === desired) {
      await ambientHandle.setVolume(timerState.settings.ambientVolume, { fade: 0.15 }).catch(() => {})
      return
    }

    if (ambientHandle) {
      const previous = ambientHandle
      ambientHandle = null
      activeAmbientId = 'none'
      await previous.stop({ fadeOut: 0.25 }).catch(() => {})
    }

    try {
      activeAmbientId = desired
      ambientHandle = await craft.audio.play(resource, {
        loop: true,
        volume: timerState.settings.ambientVolume,
        fadeIn: 0.5,
      })
    }
    catch {
      ambientHandle = null
      activeAmbientId = 'none'
    }
  }

  function playAlarm(): void {
    if (!craft.audio || !timerState.settings.playAlarmSound) return
    craft.audio.play(ALARM_SOUND_URL, { loop: false, volume: 0.85 }).catch(() => {})
  }

  function ensureTicker(): void {
    if (timerState.status === 'running' && !tickHandle) {
      tickHandle = setInterval(() => {
        const result = tickTimer(timerState)
        timerState = result.state
        if (result.completedPhase && result.nextPhase) {
          playAlarm()
          if (timerState.settings.showNotifications && craft.notifications) {
            const copy = completionNotification(result.completedPhase, result.nextPhase)
            craft.notifications.schedule({ id: `pomodoro-${Date.now()}`, title: copy.title, body: copy.body }).catch(() => {})
          }
          if (timerState.status !== 'running') {
            stopTicker()
            void syncAmbientAudio()
          }
        }
        broadcast()
      }, 1000)
    }
    else if (timerState.status !== 'running') {
      stopTicker()
    }
  }

  function stopTicker(): void {
    if (tickHandle) {
      clearInterval(tickHandle)
      tickHandle = null
    }
  }

  function openNamedWindow(target: 'timer' | 'settings' | 'about' | 'help'): void {
    if (!craft.desktop) return
    if (target === 'timer') {
      detachedOpen = true
      void craft.desktop.openWindow({
        name: 'timer',
        route: 'TimerWindow',
        title: 'Pomodoro',
        width: 220,
        height: 256,
        floating: true,
        resizable: false,
      })
      broadcast()
    }
    else if (target === 'settings') {
      void craft.desktop.openWindow({
        name: 'settings',
        route: 'Settings',
        title: 'Pomodoro Settings',
        width: 440,
        height: 520,
        minWidth: 420,
        minHeight: 500,
        resizable: false,
      })
    }
    else if (target === 'about') {
      void craft.desktop.openWindow({
        name: 'about',
        route: 'About',
        title: 'About Pomodoro',
        width: 360,
        height: 360,
        resizable: false,
      })
    }
    else if (target === 'help') {
      void craft.desktop.openWindow({
        name: 'help',
        route: 'Help',
        title: 'Pomodoro Help',
        width: 680,
        height: 580,
        minWidth: 520,
        minHeight: 440,
      })
    }
  }

  function handleAction(action: ScreenAction): void {
    switch (action.type) {
      case 'sync':
        broadcast()
        break
      case 'toggle':
        timerState = toggleTimer(timerState)
        ensureTicker()
        void syncAmbientAudio()
        broadcast()
        break
      case 'reset':
        timerState = resetTimer(timerState)
        ensureTicker()
        void syncAmbientAudio()
        broadcast()
        break
      case 'skip':
        timerState = skipPhase(timerState)
        ensureTicker()
        void syncAmbientAudio()
        broadcast()
        break
      case 'selectPhase':
        timerState = selectPhase(timerState, action.phase)
        ensureTicker()
        void syncAmbientAudio()
        broadcast()
        break
      case 'scrub':
        timerState = scrubRemainingSeconds(timerState, action.seconds)
        broadcast()
        break
      case 'updateSettings':
        timerState = applySettings(timerState, action.patch)
        void syncAmbientAudio()
        broadcast()
        break
      case 'setAmbientSound':
        timerState = applySettings(timerState, { ambientSound: action.sound })
        void syncAmbientAudio()
        broadcast()
        break
      case 'setAmbientVolume':
        timerState = applySettings(timerState, { ambientVolume: action.volume })
        void syncAmbientAudio()
        broadcast()
        break
      case 'testAlarm':
        craft.audio?.play(ALARM_SOUND_URL, { loop: false, volume: 0.85 }).catch(() => {})
        break
      case 'resetDefaults':
        timerState = applySettings(timerState, DEFAULT_SETTINGS)
        timerState = resetTimer(timerState)
        ensureTicker()
        void syncAmbientAudio()
        broadcast()
        break
      case 'setLaunchAtLogin':
        craft.desktop?.launchAtLogin?.set(action.enabled).then((result) => {
          launchAtLogin = result
          broadcast()
        }).catch(() => {})
        break
      case 'openWindow':
        craft.desktop?.statusItem?.hide(STATUS_ITEM_ID).catch(() => {})
        openNamedWindow(action.target)
        break
      case 'quit':
        stopTicker()
        void craft.audio?.stopAll({ fadeOut: 0 }).catch(() => {})
        void craft.desktop?.quit()
        break
    }
  }

  const stopMessages = craft.desktop?.onMessage((message) => {
    if (message && typeof message === 'object' && 'type' in (message as Record<string, unknown>)) {
      handleAction(message as ScreenAction)
    }
  })

  const stopCommands = craft.desktop?.onCommand((id) => {
    if (id === 'toggle') handleAction({ type: 'toggle' })
    else if (id === 'reset') handleAction({ type: 'reset' })
    else if (id === 'skip') handleAction({ type: 'skip' })
    else if (id === 'phase:pomodoro') handleAction({ type: 'selectPhase', phase: 'pomodoro' })
    else if (id === 'phase:shortBreak') handleAction({ type: 'selectPhase', phase: 'shortBreak' })
    else if (id === 'phase:longBreak') handleAction({ type: 'selectPhase', phase: 'longBreak' })
    else if (id === 'detach') handleAction({ type: 'openWindow', target: 'timer' })
    else if (id === 'settings') handleAction({ type: 'openWindow', target: 'settings' })
    else if (id === 'about') handleAction({ type: 'openWindow', target: 'about' })
    else if (id === 'help') handleAction({ type: 'openWindow', target: 'help' })
    else if (id === 'quit') handleAction({ type: 'quit' })
  })

  const stopShortcut = craft.desktop?.onGlobalShortcut?.(({ id }) => {
    if (id === 'toggle-pomodoro') handleAction({ type: 'toggle' })
  })

  const stopWindowClosed = craft.desktop?.onWindowClosed((name) => {
    if (name === 'timer') {
      detachedOpen = false
      broadcast()
    }
  })

  // Hydrate real Launch at Login status from SMAppService on launch.
  craft.desktop?.launchAtLogin?.get().then((info) => {
    launchAtLogin = info
    broadcast()
  }).catch(() => {})

  broadcast()

  return () => {
    stopTicker()
    stopMessages?.()
    stopCommands?.()
    stopShortcut?.()
    stopWindowClosed?.()
    void craft.audio?.stopAll({ fadeOut: 0 }).catch(() => {})
  }
}
