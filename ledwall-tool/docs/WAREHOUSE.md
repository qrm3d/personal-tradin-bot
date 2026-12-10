# Warehouse day runbook

Goal: spend the visit confirming the connection and iterating, not debugging basics. Everything below was rehearsed against the
simulated wall (`npm run sim`), so a failure on site points at real hardware differences, which is the information we want.

## Before you leave (10 min, Windows laptop, no Node or terminal needed)
1. Get the installer: GitHub > Actions > "ledwall-tool build" > latest green run > download `ledwall-tool-windows-latest` (a zip). Inside are two files:
   the **installer** (`LED Wall Tool Setup x.y.z.exe`) and a **portable** `.exe` that needs no install (use this on a locked-down laptop).
2. First launch: Windows SmartScreen says "Windows protected your PC" because the build is unsigned. Click **More info > Run anyway**.
   If Windows Defender Firewall asks, allow on **Private networks** (needed for the network scan).
3. Rehearse offline with fake data: open PowerShell, run `$env:LEDWALL_MOCK=1; & "C:\Path\To\LED Wall Tool.exe"` (or the portable exe). The title bar badge says MOCK DATA.
   Try the Plan tab, then Control: enable writes, Apply a change, let the 20 s keep timer auto-revert once, run the Hardware check.
4. Install **Wireshark** (its installer includes Npcap, which Windows needs for capturing). Put the VX Pro protocol PDF in `docs/` if you have it.
Developers only (needs Node 22 + git): `git pull`, `cd ledwall-tool`, `npm i`, `npm test` (49 tests), `npm run sim` for a simulated wall on 127.0.0.1:5200.

## On site, in this order (stop at the first FAIL and send me what you have)
| Step | What to do | Writes? | Expect |
|---|---|---|---|
| 0 | Laptop on the same subnet as the processor (Ethernet, same switch). Note the processor IP. | no | `ping <ip>` works in PowerShell |
| 1 | Start Wireshark capturing on the Ethernet adapter, then open **NovaLCT** and connect as usual. Don't change anything. Stop and save a .pcapng (docs/CAPTURE.md). | no | a .pcapng |
| 2 | Close NovaLCT. Open LED Wall Tool > Control > **Hardware check**, type the IP, press **Run read-only check**. | only the library's enumeration broadcast | all PASS (a WARN for screen layout is fine on a fresh unit). Press **Save report**. |
| 3 | Same box: tick **write tests**, type `I AM ON SITE`, run, confirm the dialog. Watch the wall. | brightness -3 points then exact restore, gamma no-op | 2a/2b/2c PASS, "Baseline restored: yes". You should see a barely visible dim and return. |
| 4 | Connect in Control, compare Status with NovaLCT's numbers. | no | match |
| 5 | Enable writes, change brightness a little, **do not press Keep**, watch it auto-revert. | yes (tiny) | reverts in 20 s |

Close NovaLCT before steps 2 to 5 (two programs talking to one processor can confuse it).
Send back: the hwcheck report (.json), the .pcapng, and "Export diagnostics" from the app.

## Plan checks to add on site (10 min)
- In the Plan tab (Windows or Mac), enter the wall you are looking at (real panel pixel size and wattage from the spec sheet), connect in Control, then press **Compare to live wall**.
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
