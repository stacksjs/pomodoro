/* eslint-disable no-console */
import { buildPomodoro } from './build'

async function main(): Promise<void> {
  const { appBundle } = await buildPomodoro()
  console.log(`Launching ${appBundle}...`)
  Bun.spawnSync(['pkill', '-f', 'Pomodoro.app/Contents/MacOS/Pomodoro'], { stdout: 'ignore', stderr: 'ignore' })
  const opener = Bun.spawnSync(['open', '-n', appBundle], { stdout: 'inherit', stderr: 'inherit' })
  if (opener.exitCode !== 0) {
    throw new Error('Failed to launch Pomodoro.app')
  }
}

void main()
