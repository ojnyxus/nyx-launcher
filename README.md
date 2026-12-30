<p align="center">
  <img src="docs/banner.png" alt="NYX - Minecraft launcher, PvP client and lobby" width="100%">
</p>

**NYX** is a Minecraft launcher, a client-side PvP mod and the small platform behind them: accounts, cosmetics, friends and parties.

## What is inside

| Folder | What it is |
|---|---|
| `NyxLauncher/` | Electron launcher for Windows, Linux and macOS |
| `NyxCombat/` | Client-side Fabric mod for Minecraft 1.21.11 (Java 21) |
| `NyxCloud/` | Supabase backend (database, Edge Function) and the website |

## Features

**Launcher**
- Every Minecraft version with Vanilla, Fabric, Quilt, Forge or NeoForge
- Instances, Modrinth browser, `.mrpack` import and export
- "My mod files": add your jars once, the matching one is used for each instance
- Animated 3D character with your skin and cape
- World backups before every start
- Sign in through the browser, Discord Rich Presence, minimize to tray

**NYX Combat (mod)**
- Combat HUD with an editor and presets, equipment wear, combo, totem and cooldown tracking
- Warnings for armor about to break and your last totem
- Lobby with friends, parties, chat, game modes, wardrobe and stats
- Zoom, freelook and a custom crosshair

It is a client-side utility: no cheats and no automation.

## Building

You need [Node.js](https://nodejs.org) and, for the mod, JDK 21. Put your Supabase **anon / publishable** key in:

- `NyxLauncher/src/main/core/nyxconfig.js`
- `NyxCombat/src/main/java/dev/nyxcombat/cosmetics/NyxServer.java`
- `NyxCloud/site/js/config.js`

Never put the `service_role` / secret key in any of these files.

```bash
# Launcher
cd NyxLauncher
npm install
npm test
npm run dist          # Windows
npm run dist:linux    # Linux (AppImage)
npm run dist:mac      # macOS (on a Mac, experimental)

# Mod
cd NyxCombat
./gradlew build       # Windows: .\gradlew.bat build

# Backend
cd NyxCloud
npm test
npx supabase functions deploy api --no-verify-jwt
```

Run the SQL files from `NyxCloud/supabase/migrations/` in order in the Supabase SQL editor. More detail (in Polish): `NyxCloud/SUPABASE_SETUP_PL.md`.

## Credits

- [Fabric](https://fabricmc.net) and [Modrinth](https://modrinth.com)
- [authlib-injector](https://github.com/yushijinhun/authlib-injector) (AGPL-3.0), downloaded at runtime for offline-account skins

## License

All rights reserved. NYX is not affiliated with Mojang Studios or Microsoft.
