import type { NativeCraft } from '@stacksjs/stx/native'
import type { AppBroadcast, AppSnapshot, ScreenAction } from './protocol'
import { STORAGE_KEY_SETTINGS, STORAGE_KEY_STATE } from './protocol'
import { createInitialState } from './timer-engine'

export function readInitialSnapshot(): AppSnapshot {
  const craft = (globalThis as unknown as { craft?: NativeCraft }).craft
  const savedState = craft?.storage?.getSync?.(STORAGE_KEY_STATE) as AppSnapshot | null | undefined
  if (savedState && savedState.timer && savedState.timer.settings) {
    return savedState
  }
  const savedSettings = craft?.storage?.getSync?.(STORAGE_KEY_SETTINGS) as Partial<AppSnapshot['timer']['settings']> | null | undefined
  return {
    timer: createInitialState(savedSettings ?? undefined),
    launchAtLogin: { enabled: false, status: 'notRegistered', supported: true },
    detachedOpen: false,
    version: craft?.app?.version || '1.0.0',
  }
}

export function dispatchAction(action: ScreenAction): void {
  const craft = (globalThis as unknown as { craft?: NativeCraft }).craft
  craft?.desktop?.post(action).catch(() => {})
}

export function subscribeSnapshot(onSnapshot: (snapshot: AppSnapshot) => void): () => void {
  const craft = (globalThis as unknown as { craft?: NativeCraft }).craft
  if (!craft?.desktop) return () => {}
  const stop = craft.desktop.onMessage((message, from) => {
    if (from !== '__app') return
    const payload = message as AppBroadcast | null
    if (payload && payload.type === 'snapshot' && payload.snapshot) {
      onSnapshot(payload.snapshot)
    }
  })
  // Request fresh state immediately on mount.
  dispatchAction({ type: 'sync' })
  return stop
}
