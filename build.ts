/* eslint-disable no-console */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { compileNativeBundle } from '@stacksjs/stx/native'
import { buildMacOSNative } from 'craft-native/macos'
import pkg from './package.json' with { type: 'json' }
import { buildTrayMenu, createInitialState, formatTime } from './src/timer-engine'

const root = import.meta.dir
const outDir = resolve(root, 'dist')
const nativeOutDir = join(outDir, 'native')
const appBundle = join(outDir, 'Pomodoro.app')
const BUNDLE_ID = 'com.stacksjs.pomodoro'
const VERSION = pkg.version && pkg.version !== '0.0.0' ? pkg.version : '1.0.0'

export interface BuildPomodoroOptions {
  testDriver?: boolean
  dmg?: boolean
}

async function run(args: string[], cwd = root): Promise<void> {
  const child = Bun.spawn(args, { cwd, stdout: 'inherit', stderr: 'inherit' })
  if (await child.exited !== 0)
    throw new Error(`Command failed: ${args.join(' ')}`)
}

function buildIcns(targetIcnsPath: string): boolean {
  const iconsDir = join(root, 'resources/icons')
  if (!existsSync(iconsDir)) return false
  const iconsetDir = join(outDir, 'AppIcon.iconset')
  rmSync(iconsetDir, { recursive: true, force: true })
  mkdirSync(iconsetDir, { recursive: true })
  const mapping: Array<[string, string]> = [
    ['pomodoro-16-1x.png', 'icon_16x16.png'],
    ['pomodoro-16-2x.png', 'icon_16x16@2x.png'],
    ['pomodoro-32-1x.png', 'icon_32x32.png'],
    ['pomodoro-32-2x.png', 'icon_32x32@2x.png'],
    ['pomodoro-128-1x.png', 'icon_128x128.png'],
    ['pomodoro-128-2x.png', 'icon_128x128@2x.png'],
    ['pomodoro-256-1x.png', 'icon_256x256.png'],
    ['pomodoro-256-2x.png', 'icon_256x256@2x.png'],
    ['pomodoro-512-1x.png', 'icon_512x512.png'],
    ['pomodoro-512-2x.png', 'icon_512x512@2x.png'],
  ]
  for (const [src, dst] of mapping) {
    const full = join(iconsDir, src)
    if (existsSync(full)) cpSync(full, join(iconsetDir, dst))
  }
  const res = Bun.spawnSync(['iconutil', '-c', 'icns', iconsetDir, '-o', targetIcnsPath], { stdout: 'pipe', stderr: 'pipe' })
  rmSync(iconsetDir, { recursive: true, force: true })
  return res.exitCode === 0 && existsSync(targetIcnsPath)
}

function infoPlist(version: string, hasIcon: boolean): string {
  const iconEntry = hasIcon ? '  <key>CFBundleIconFile</key>\n  <string>AppIcon</string>\n' : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Pomodoro</string>
  <key>CFBundleExecutable</key>
  <string>Pomodoro</string>
${iconEntry}  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Pomodoro</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundleVersion</key>
  <string>${process.env.GITHUB_RUN_NUMBER || '1'}</string>
  <key>LSApplicationCategoryType</key>
  <string>public.app-category.productivity</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSHumanReadableCopyright</key>
  <string>Copyright © Stacks.js. All rights reserved.</string>
</dict>
</plist>
`
}

export async function buildPomodoro(options: BuildPomodoroOptions = {}): Promise<{ appBundle: string, executable: string }> {
  const testDriver = options.testDriver ?? process.argv.includes('--test-driver')
  const buildDmg = options.dmg ?? process.argv.includes('--dmg')
  if (process.platform !== 'darwin')
    throw new Error('Pomodoro native macOS build must run on macOS.')

  mkdirSync(nativeOutDir, { recursive: true })
  console.log(`Compiling Pomodoro ${VERSION} STX native bundle...`)
  const compiled = await compileNativeBundle({
    screens: {
      Popover: 'src/screens/Popover.stx',
      TimerWindow: 'src/screens/TimerWindow.stx',
      Settings: 'src/screens/Settings.stx',
      About: 'src/screens/About.stx',
      Help: 'src/screens/Help.stx',
    },
    app: 'src/app.ts',
    initialScreen: 'Popover',
    root,
    minify: !testDriver,
    outFile: 'dist/native/native-screen.js',
  })

  const diagnostics = compiled.diagnostics.filter(item => item.message !== 'dropped-subtree: script')
  if (diagnostics.length > 0) {
    throw new Error(`Native STX compilation diagnostics:\n${JSON.stringify(diagnostics, null, 2)}`)
  }
  if (!compiled.outFile) {
    throw new Error('Native STX compiler did not emit outFile.')
  }

  console.log('Compiling Craft native macOS Swift/AppKit host (zig-js + AVFoundation + UserNotifications)...')
  const built = await buildMacOSNative({
    outdir: nativeOutDir,
    nativeBundle: compiled.outFile,
    audio: true,
    notifications: true,
    testDriver,
    minimumSystemVersion: '13.0',
  })

  const links = Bun.spawnSync(['otool', '-L', built.executable]).stdout.toString()
  if (links.includes('JavaScriptCore.framework') || links.includes('WebKit.framework')) {
    throw new Error('Native Pomodoro binary must not link WebKit or system JavaScriptCore.')
  }

  // Assemble Pomodoro.app bundle
  rmSync(appBundle, { recursive: true, force: true })
  const macosDir = join(appBundle, 'Contents/MacOS')
  const resDir = join(appBundle, 'Contents/Resources')
  mkdirSync(macosDir, { recursive: true })
  mkdirSync(resDir, { recursive: true })

  const executable = join(macosDir, 'Pomodoro')
  cpSync(built.executable, executable)
  cpSync(built.bundle, join(resDir, 'native-screen.js'))
  cpSync(join(root, 'resources/sounds'), join(resDir, 'sounds'), { recursive: true })
  cpSync(join(root, 'resources/images'), join(resDir, 'images'), { recursive: true })

  const hasIcon = buildIcns(join(resDir, 'AppIcon.icns'))
  writeFileSync(join(appBundle, 'Contents/Info.plist'), infoPlist(VERSION, hasIcon))

  const initial = createInitialState()
  writeFileSync(join(resDir, 'craft-app.json'), `${JSON.stringify({
    title: 'Pomodoro',
    route: 'Popover',
    session: false,
    menuBarOnly: true,
    nativeApp: '__app',
    statusItems: [
      {
        id: 'pomodoro',
        title: formatTime(initial.remainingSeconds),
        monospacedDigits: true,
        icon: 'timer',
        tooltip: 'Pomodoro Timer',
        popover: {
          route: 'Popover',
          width: 320,
          height: 464,
        },
        menu: buildTrayMenu(initial),
      },
    ],
    globalShortcuts: [
      { id: 'toggle-pomodoro', accelerator: 'cmd+shift+p' },
    ],
  }, null, 2)}\n`)

  // Code sign (Developer ID if configured, otherwise ad-hoc so macOS runs it cleanly)
  const signIdentity = process.env.APPLE_SIGNING_IDENTITY || '-'
  await run(['codesign', '--force', '--deep', '--sign', signIdentity, appBundle])
  console.log(`  ✓ app: ${appBundle}`)

  if (buildDmg) {
    const dmgPath = join(outDir, 'Pomodoro.dmg')
    rmSync(dmgPath, { force: true })
    await run([
      'create-dmg',
      '--volname',
      'Pomodoro',
      '--window-pos',
      '200',
      '120',
      '--window-size',
      '800',
      '500',
      '--background',
      join(root, 'resources/images/dmg-bg.jpg'),
      '--icon-size',
      '128',
      '--app-drop-link',
      '600',
      '250',
      '--icon',
      'Pomodoro.app',
      '200',
      '250',
      dmgPath,
      appBundle,
    ])
    console.log(`  ✓ dmg: ${dmgPath}`)
  }

  return { appBundle, executable }
}

if (import.meta.main) {
  void buildPomodoro().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
