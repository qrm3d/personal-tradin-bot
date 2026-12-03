# ledwall-tool

Simpler, read-only-first replacement for NovaLCT for NovaStar VX400/600/1000/2000 Pro processors over Ethernet. Electron app.

**Status: unverified on real hardware.** Reads by default; brightness/gamma/test-pattern writes exist but are off until you enable them, and are guarded (ceiling, ramp, keep-or-revert, backup, read-back). No firmware flashing, no screen-layout writes. Note: the underlying library sends one broadcast enumeration write (SetSortOrder) on connect, same as NovaLCT.

## Run
    npm i
    npm test                         # driver safety tests + mock round-trip
    node tools/ui-smoke.cjs          # headless UI check with mock data
    npm run start -- --mock          # Electron UI with mock data (writable mock)
    npm run start                    # Electron UI against real devices (read-only)
    npm run probe [ip]               # discovery + open session
    npm run sim                      # simulated VX600 wall on 127.0.0.1:5200 (connect the real app to it)
    npm run hwcheck <ip> [-- --allow-writes]   # staged hardware qualification, writes a report file
    npm run dist                     # package installer (CI builds Win/Mac/Linux: Actions > ledwall-tool build)

Note: in the build container the Electron binary did not download, so Electron itself has not been launched yet; the UI was verified in Chromium and main.mjs was only syntax-checked.

## Layout
- `src/core/` driver interface, mock driver, read-only NovaStar driver, service
- `app/` Electron main/preload/renderer (no write IPC channel exists)
- `src/sim/` protocol-level fake device (speaks the real wire format) for off-site testing
- `src/hwcheck.mjs`, `tools/hwcheck.mjs` staged on-site checks
- `docs/WAREHOUSE.md` test-day runbook, `docs/PLAN.md` roadmap, `docs/CAPTURE.md` Wireshark guide

## Credits
Protocol support comes from [sarakusha/novastar](https://github.com/sarakusha/novastar) (MIT, Copyright (c) 2019 Andrei Sarakeev). Not affiliated with NovaStar; "NovaStar"/"NovaLCT" are their trademarks.
