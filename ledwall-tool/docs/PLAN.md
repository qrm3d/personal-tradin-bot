# LED wall tool: plan (working name: ledwall-tool)

Goal: a simpler, less finicky replacement for NovaLCT for NovaStar VX400/600/1000/2000 **Pro** processors over Ethernet. Electron desktop app.

## Foundation
- `sarakusha/novastar` (MIT, reverse-engineered): `@novastar/net`, `@novastar/codec`, `@novastar/screen`. Keep its copyright notice.
- Its device table names VX400/VX600/VX1000/H9 (read from the code), but nothing about the Pro variants and no tested-hardware list. Compatibility is UNVERIFIED until hwcheck runs on your gear.

## Known references (conflicting, to be verified with Wireshark)
- TCP 5200: register protocol (sarakusha, Companion module). UDP 3800: legacy discovery.
- TCP 15200 / RS232 115200 8N1: VX Pro control protocol doc (V1.0.0, 2024-12-14). Not yet read: manuals.plus is blocked from this container.
- Companion H-series module: UDP 6000.

## Phases
0. Probe: DONE (src/probe.mjs). Driver layer, mock, read-only driver, Electron UI: DONE, hardware-unverified.
1. Capture: Wireshark of NovaLCT talking to your VX Pro (sarakusha ships `wireshark/novastar.lua`). Settles port/protocol questions.
2. Read-only app: device list, status, brightness, input, layout.
3. Safe writes: dry-run diff, confirm, config backup first. Brightness, input, presets.
4. Layout wizard / presets / batch ops (the usability win).
5. Receiving cards, calibration. Only if captures show feasibility. Firmware flashing: out of scope.

## Open items for you
- Download the VX Pro control protocol PDF from NovaStar and put it in docs/ (or allow manuals.plus for this session).
- Run: `npm i && node src/probe.mjs [ip]` on a machine on the same LAN, paste output.
- Decide: create a separate repo (I'm scoped to personal-tradin-bot; this folder is staging).

## Status (updated)
Done off-site: guarded writes (brightness, gamma, test pattern), presets, backups/undo, keep-or-revert, ceiling/ramp, diagnostics export, protocol-level simulator, staged hwcheck, packaging config + CI. See docs/WAREHOUSE.md. Not done: receiving-card config, calibration, layout editing (need captures; layout/firmware writes deliberately excluded).
