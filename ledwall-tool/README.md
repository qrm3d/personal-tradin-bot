# ledwall-tool

Simpler, read-only-first replacement for NovaLCT for NovaStar VX400/600/1000/2000 Pro processors over Ethernet. Electron app.

**Status: unverified on real hardware. Read-only. No firmware flashing, ever.**

## Run
    npm i
    npm test                         # driver safety tests + mock round-trip
    node tools/ui-smoke.cjs          # headless UI check with mock data
    npm run start -- --mock          # Electron UI with mock data
    npm run start                    # Electron UI against real devices (read-only)
    npm run probe [ip]               # discovery + open session, no commands sent

Note: in the build container the Electron binary did not download, so Electron itself has not been launched yet; the UI was verified in Chromium and main.mjs was only syntax-checked.

## Layout
- `src/core/` driver interface, mock driver, read-only NovaStar driver, service
- `app/` Electron main/preload/renderer (no write IPC channel exists)
- `docs/PLAN.md` roadmap, `docs/CAPTURE.md` Wireshark guide

## Credits
Protocol support comes from [sarakusha/novastar](https://github.com/sarakusha/novastar) (MIT, Copyright (c) 2019 Andrei Sarakeev). Not affiliated with NovaStar; "NovaStar"/"NovaLCT" are their trademarks.
