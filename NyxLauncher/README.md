# NYX Launcher 2.5.0

An Electron launcher for **NYX COMBAT** (Fabric, Minecraft 1.21.11) in the style of Silent Client:
dark, minimal, one big PLAY button - plus instances, a Modrinth mod browser, a server list and Java/RAM settings.

> **Status: version 1.0.0 - feature-complete, but never run on a real machine yet.**
> The author's environment had no internet, so only the pure logic (rules, launch arguments, instances, server ping)
> is covered by offline unit tests (`npm test`, 8 passing). Downloading from Mojang/Fabric/Modrinth, Microsoft
> sign-in and the UI itself are untested. Report any error text and it will be fixed.

## Features

- **PLAY** - downloads Minecraft 1.21.11, Fabric loader, libraries, assets and Mojang's Java 21 runtime, then starts the game
- **Accounts** - Microsoft sign-in (via the `msmc` library, official Microsoft window) and offline nicknames;
  Microsoft tokens are stored encrypted with Windows (Electron safeStorage)
- **Instances** - separate game folders (mods, saves, options) with optional per-instance RAM
- **Modrinth browser** - search mods, resource packs and shaders for 1.21.11 (Fabric), one-click install with
  required dependencies (SHA-512 verified), enable/disable/remove installed content
- **Servers** - saved list with live status (MOTD, players, ping); **Join** starts the game directly on the server
- **Settings** - RAM slider, JVM arguments, custom Java path (default: automatic Java 21), accent color
- **NYX COMBAT** is copied from `bundled-mods/` into the default instance on every launch (if the jar is missing, the launcher tries the `nyxcombat` project on Modrinth); Fabric API is auto-installed
- **Home** shows whether the mod and Fabric API are in the selected instance
- **Sodium & Lithium** are downloaded from Modrinth automatically on first launch of every instance (per-instance opt-out; a jar you disabled stays disabled)
- **NYX Account** - sign in / register on the NYX platform, link your Microsoft Minecraft account (verified through Mojang's session server), upload a custom skin with preview, equip cosmetics, redeem codes. Server URL is configurable in Settings > NYX server (Supabase URL + anon key; see the `NyxCloud` project and its SUPABASE_SETUP_PL.md).

## Run it (Windows 11)

Requirements: **Node.js 20+** (https://nodejs.org).

1. Put your NYX COMBAT jar into `bundled-mods/`.
2. Double-click `run.bat` (or run `npm install` then `npm start`).

## Build the installer / .exe

Double-click `build-exe.bat` (or `npm run dist`). Output in `dist/`: an installer and a portable `.exe`.
The jar from `bundled-mods/` is packed inside.

## Where data lives

`%APPDATA%\NyxLauncher` - `launcher.json` (settings, accounts, servers), `instances\`, `libraries\`, `assets\`,
`versions\`, `runtime\`. Delete the folder to reset everything.

## NYX Account

The launcher talks to the NYX platform API (project `NyxPlatform`). Run it locally with `node server/src/server.js` or deploy it and put
its URL in Settings > NYX server. `npm test` also runs an integration test of the launcher's API client against the real server
(when `NyxPlatform` is next to the launcher folder).

**Not yet in the game:** the skin and cosmetics are stored and served, but the mod does not render them on players yet
(that needs skin/cape mixins and has to be verified in-game).

## Notes

- **Microsoft login** uses the default app registration shipped with `msmc`. If you publish the launcher, register
  your own Azure application and pass its client id to `msmc`; the code is in `src/main/core/auth.js`.
- **Offline accounts** only work in singleplayer and offline-mode servers.
- Launching works by reproducing the official launcher's arguments (`mojang.js`, `launch.js`); the logic is unit-tested
  but not yet verified against a real 1.21.11 start.
- The mod itself (NYX COMBAT) is a separate project; this launcher only installs and starts it.

## Project layout

```
src/main/main.js          window, safe storage, startup
src/main/ipc.js           validated bridge UI <-> core
src/main/preload.js       the only API exposed to the UI
src/main/core/            mojang, fabric, launch, modrinth, instances, auth, servers, store, util
src/renderer/             index.html, styles.css, app.js (UI, no frameworks)
test/core.test.js         offline unit tests
bundled-mods/             put NYX COMBAT jar here
```


## 2.5.0 - what changed

* **Apple-style look**: light and dark theme follow Windows, frosted cards, iOS-style switches, segmented tabs, capsule PLAY button.
* **Problem helper**: when a launch fails or the game crashes, a sheet explains the problem in plain words and offers one-click fixes
  (more/less memory, built-in Java, reset Java arguments, re-download game files, turn off the mod that clashes, safe mode with only
  NYX COMBAT + Fabric API, install Fabric API, reset NYX COMBAT settings, open crash report). "Copy report" removes tokens and your
  Windows user name. Fixes only touch launcher data - never worlds. Code: `core/diagnose.js` (rules) and `core/fixes.js` (repairs).
* **Performance tab** (Mods > Performance): profiles *Max FPS / Balanced / Low-end PC* and a switch per mod: Sodium, Lithium, FerriteCore,
  ImmediatelyFast (on by default) plus Entity Culling, More Culling, ModernFix, Dynamic FPS, BadOptimizations, Noisium. "Apply" writes the
  profile's video settings to `options.txt` (backup `options.txt.nyxbak`). New instances start on *Max FPS* and get its video settings
  only if they have no `options.txt` yet. A mod without a 1.21.11 build is retried after 12 hours, not on every launch.
* **News** card on Home (`GET /news`), NSIS installer with branding (`build/`), skins/capes fix (see below).

### Skins and capes need the NYX server address
The game only asks the NYX server for skins when the launcher passes `-Dnyx.api`. The default URL is now in `src/main/core/nyxconfig.js`.
Paste the project's public **anon key** into `anonKey` there before building (needed for sign-in; skins/capes in-game work without it).
Players must also sign in with the **same Microsoft account** that is linked on their NYX account - offline accounts have a different UUID.

### Installer
`build-exe.bat` (or `npm run dist`) builds an NSIS installer: directory choice, desktop + Start menu shortcut, "Run NYX Launcher" at the end,
dark header/sidebar images from `build/*.bmp`. The NSIS part could not be run where this was written, so test the installer once.

### Tests
`npm test` - core (10), diagnose + fixes (7), NYX integration (11, needs the `NyxCloud` folder next to this one).
