# Warehouse day runbook

Goal: spend the visit confirming the connection and iterating, not debugging basics. Everything below was rehearsed against the
simulated wall (`npm run sim`), so a failure on site points at real hardware differences, which is the information we want.

## Before you leave (10 min, on any laptop with internet)
1. `git pull`, `cd ledwall-tool && npm i`, `npm test` (29 tests should pass).
2. Get the installer: GitHub > Actions > "ledwall-tool build" > Run workflow, download the artifact for your OS (unsigned: Windows SmartScreen / macOS Gatekeeper will warn; choose "Run anyway" / right-click Open).
3. Rehearse offline: `npm run sim` in one terminal, `npm run start` in another, Connect to `127.0.0.1:5200`. Try Preview, enable writes, Apply, let the keep timer auto-revert once.
4. Put the VX Pro protocol PDF in `docs/` if you have it.

## On site, in this order (stop at the first FAIL and send me the report)
| Step | Command | Writes? | Expect |
|---|---|---|---|
| 0 | Laptop on the same subnet as the processor (Ethernet, same switch). Note the processor IP. | no | ping works |
| 1 | Run **NovaLCT's usual connection** once, with Wireshark capturing (docs/CAPTURE.md). Don't change anything. | no | a .pcapng |
| 2 | `npm run hwcheck <ip>` | only the library's enumeration broadcast | Stage 1 all PASS (WARN for screen layout is OK on a fresh unit) |
| 3 | `npm run hwcheck <ip> -- --allow-writes`, type `I AM ON SITE` | brightness -3 points then exact restore, gamma no-op | 2a/2b/2c PASS, "baseline restored: OK". Watch the wall: you should see a barely visible dim and return. |
| 4 | Launch the app, Connect, look at Status | no | numbers match NovaLCT |
| 5 | In the app: enable writes, change brightness a little, **do not press Keep**, watch it auto-revert | yes (tiny) | reverts in 20 s |

Send back: `hwcheck-reports/*.json`, the .pcapng, and "Export diagnostics" from the app. That is enough for me to iterate off site.

## Plan checks to add on site (10 min)
- In the Plan tab, enter the wall you are looking at (real panel pixel size and wattage from the spec sheet), connect in Control, then press **Compare to live wall**.
  Any red line is a real difference between plan and what NovaLCT configured. Screenshot it.
- In NovaLCT, export the screen config (.scr) and the cabinet package (.ncp) for ONE simple layout (e.g. 4x3 cabinets) and save the pixel size used.
  Those are the sample files needed before any layout export/push can be built.

## Safety net (what stops a bad day)
- Writes are OFF by default; enabling needs a typed phrase.
- Brightness can never be raised above the **ceiling** (default 100%, set it to your current level on a live wall); large increases **ramp** in steps of at most 25 points (configurable) and abort if the wall doesn't follow.
- Every change is **keep-or-revert**: no confirmation within 20 s and it reverts itself.
- Every write takes a backup first and is **read back**. Restores are **byte-exact** (a naive restore drifts, see below).
- No screen/cabinet config writes, no factory reset, no firmware, no test-pattern writes unless you pick one.
- If something looks wrong: close the app. Nothing persists on the processor from this tool except the brightness/gamma values you chose. NovaLCT can always set them back.

## What the simulator found (so you know it earns its keep)
1. The library's `reload()` is not purely read-only: it begins with a broadcast `SetSortOrder` write (same as NovaLCT). Docs and tests now say so and audit it.
2. Naive "read then write the same brightness" drifts: 125 of 256 byte values come back one step brighter; five restores walked 184 to 186. Fixed with a byte-exact restore.
3. Revert wrote the display-mode register even after a brightness-only change. Now only changed fields are restored.
4. A misbehaving device could keep enumeration running forever (320,000 requests in 15 s). Connect now times out.
5. A unit with no valid screen layout made connect fail outright. It now connects and explains.
6. Brightness/gamma are written as ONE unacknowledged broadcast to all receiving cards, so the read-back is the only proof a write landed.

## What the simulator can NOT tell us
It is built from the same reverse-engineered understanding as the library. It proves our code, unit handling and failure
handling; it cannot prove a real VX Pro behaves the same. Open questions only the wall can answer:
- Does the library's receiving-card model (sender + receiving cards) match a VX Pro's internal sender? (Library knows VX400/600/1000/H9 by name; Pro variants unconfirmed.)
- TCP 5200 (library) vs 15200 (VX Pro control doc): the Wireshark capture settles it.
- Gamma range 1.0-4.0 and the "normal" display-mode value are assumptions.
- Does the Electron packaged build run on your OS (the Electron binary could not be downloaded in the build sandbox, so it has never been launched)?
