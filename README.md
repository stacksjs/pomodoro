<p align="center"><img src=".github/art/cover.jpg" alt="Social Card of this repo"></p>

[![GitHub Actions](https://img.shields.io/github/actions/workflow/status/stacksjs/pomodoro/ci.yml?style=flat-square&branch=main)](https://github.com/stacksjs/pomodoro/actions?query=workflow%3Aci)
[![Commitizen friendly](https://img.shields.io/badge/commitizen-friendly-brightgreen.svg)](http://commitizen.github.io/cz-cli/)

# Pomodoro.app

A minimal, native macOS menu bar Pomodoro timer built with [STX](https://github.com/stacksjs/stx) and [Craft](https://github.com/craft-native/craft) — compiling declarative `.stx` screens and components directly into native AppKit & Swift controls with zero WebView.

## Features

- **100% Native macOS UI** — `.stx` components compile to real AppKit/Swift controls (`NSStatusItem`, `NSPanel` popover vibrancy, `NSSlider`, `NSSwitch`, `NSSegmentedControl`, `NSPopUpButton`, CoreGraphics SVG ring) driven by `zig-js`, with zero WebKit/Electron overhead
- **Menu Bar Countdown** — Always-visible monospaced countdown (`25:00`) in your menu bar; left-click opens the popover, right-click opens quick controls
- **Detachable Floating Timer** — Pop out an always-on-top compact ring timer synchronized in real time with the menu bar
- **Focus Soundscapes & Chimes** — Built-in native `AVFoundation` ambient soundscapes (Rain, Forest, Fireplace, River, Ocean Waves, Waterfall) with volume control and completion chimes
- **Global Shortcut** — Press `⌘⇧P` from any app to start or pause your timer
- **Native Settings & Launch at Login** — Customize Focus, Short Break, and Long Break durations, auto-start transitions, desktop notifications, and real `SMAppService` Launch at Login

## Prerequisites

- macOS 13.0 (Ventura) or later
- Xcode Command Line Tools (`swiftc`, `codesign`, `iconutil`)
- [Bun](https://bun.sh/) 1.3+

## Development

```bash
# Install dependencies
bun install

# Build and launch Pomodoro.app
bun run dev

# Build Pomodoro.app into dist/Pomodoro.app
bun run build

# Build distributable DMG into dist/Pomodoro.dmg
bun run package
```

## Testing

```bash
# Run unit tests
bun test

# Run full native macOS AppKit end-to-end test
bun run test:native

# Lint, typecheck, and unit tests
bun run check
```

## Project Structure

- `src/app.ts` — Background `__app` runtime owning the timer loop, menu bar status item, native audio (`AVFoundation`), notifications, global shortcut, and Launch at Login
- `src/timer-engine.ts` — Pure Pomodoro state machine, settings validation, formatting, and tray menu builder
- `src/protocol.ts` & `src/client-sync.ts` — Cross-window synchronization between `__app` and native screens
- `src/components/` — Reusable `.stx` native components (`TimerRing.stx`, `PresetPills.stx`, `SoundscapeRow.stx`, `PopoverFooter.stx`)
- `src/screens/` — Native macOS screens (`Popover.stx`, `TimerWindow.stx`, `Settings.stx`, `About.stx`, `Help.stx`)
- `resources/` — Bundled sounds (`alarm.mp3` + 6 ambient soundscapes), app icons, and help artwork
- `build.ts` — Compiles STX screens + Craft's native macOS Swift/AppKit host into `dist/Pomodoro.app`

## Community

- [Discussions on GitHub](https://github.com/stacksjs/pomodoro/discussions)
- [Stacks Discord Server](https://stacksjs.com/discord)

## License

The MIT License (MIT). Please see [LICENSE](LICENSE.md) for more information.

Made with 💙
