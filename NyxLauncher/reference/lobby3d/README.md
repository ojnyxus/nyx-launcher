# Reference 3D lobby (NOT used by the app)

A working three.js scene of the NYX lobby: Plains biome (hills, blocky trees, flowers, clouds, sun + shadows), Minecraft player
models wearing REAL skins (Steve/Alex, 64x32 legacy skins upgraded to 64x64), idle animation, emotes, camera presets with drift,
name tags, clean disposal. Tested in headless Chromium (see ../../test/lobby3d-harness.html and test/visual/lobby3d.mjs).

It was built before the decision that the lobby must live INSIDE Minecraft (the mod), not in the launcher, so it is kept only as a
visual/behavioural reference and for a possible launcher preview. It is outside the packaged app (package.json "files").
The in-game lobby uses a 2.5D diorama (src/main/java/dev/nyxcombat/lobby/*) because real 3D inside a GUI needs APIs that could
not be verified without the Minecraft jars.
