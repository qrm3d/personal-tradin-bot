# Plan + control: integration plan (phases 1-3 built; see Status at the end)

Goal: one tool that plans a wall (data, power, capacity checks) AND controls/verifies it on the real processor.

## What exists (researched, not assumed)
[samandrsn/ledwalltool](https://github.com/samandrsn/ledwalltool): macOS-only Swift planner, MIT (c) 2026 Sam Anderson, v1.3.1, active (5 releases in 5 weeks).
- Project file `.ledwall` is plain JSON (top keys: walls, processors, panelTypes, servers, settings, equipment, comp, titleBlock...). Wall = cols x rows grid + panelTypeID + processorID + data/power wiring.
- Documented algorithms (read from Routing.swift / Analysis.swift): wiring presets N/S/Z/U/C/center-out; `recommend()` scores `runs*100 + 30 if balanced + 1 if horizontal`; port capacity `650000*60/frameRate`, halved above 8-bit (NovaStar); panels per port = `capacity / (pxW*pxH)`; circuit capacity `volts*breaker*derate / wMax`; ~23 checks (capacity, run length, power leg, canvas fit, input size, Hz mismatch...).
- It does NOT export NovaLCT files ("needs sample files") and has no device I/O.
- Their docs give NO port counts for VX Pro models. I must not guess them: verify against NovaStar spec sheets before shipping a catalog.

## Why combine (the unique value)
Plan vs actual. The plan knows cabinet grid, pixels per cabinet, cabinets per port, processor model, input size, frame rate. The control side can READ the live layout (screens, cabinets per port) and diff it against the plan. Read-only, safe, and neither tool has it.

## Proposed phases (each independently useful and testable off-site)
1. **Planner core** (pure JS, no hardware): model + wiring presets + capacity/power checks, clean-room reimplementation from the documented algorithms (MIT attribution). Read/write a `.ledwall`-compatible subset so existing plans open. Tests: property tests (every panel on exactly one run, runs <= cap, ports <= available) + their 5 sample files as fixtures. Limit: we have no golden outputs from their app, so we verify invariants and hand-checked cases, not byte-for-byte parity.
2. **Planner UI**: grid editor, data map, power map, live check list, CSV cable list, PNG pixel map. (Not in v1: PDF drawing sets, labels, 3D, comp/mask.)
3. **Plan vs live** (read-only): connect, read layout, diff against the plan, flag mismatches.
4. **Push plan to wall**: NOT planned until we have NovaLCT-exported samples. Layout writes stay excluded until verified on a spare unit.
5. **NovaLCT file interop**: export a known layout from NovaLCT at the warehouse (.scr/.ncp), decode it with the library, then decide whether writing is feasible.

## Risks (devil's advocate)
- Duplication: their tool is good and moving fast. Cheaper alternative: just IMPORT .ledwall and build only the control + plan-vs-live bridge. Cost: macOS-only authoring, their format can change.
- Wrong planner numbers are worse than none (a "passes" that fails on site). Every catalog number needs a source; unknowns show as "unverified", never defaulted.
- Scope creep: their feature list is large. Phase 1-3 only.
- Their DISCLAIMER applies in spirit: a planning aid, verify power/rigging/data with qualified people.

## Warehouse additions
- Export a .scr and .ncp from NovaLCT for one simple known layout (e.g. 4x3 cabinets) and include the cabinet model/pixel size used.

## Status (2026-12-10)
Built: phase 1 (planner core) and phase 2 (Plan tab, CSV exports, SVG data map) and phase 3 (plan vs live, read-only). 49 tests.
Decisions taken without an answer from the user (revisit if wrong): own cross-platform planner that also opens .ledwall files; scope = data map +
capacity checks, power + circuit checks, plan vs live, CSV exports.
Verification: VX Pro port counts (4/6/10/20) and total pixels (2.6/3.9/6.5/13M) corroborated by distributor listings; 650,000 px/port is derived;
max input and 10-bit halving are unverified. Reference-app parity was NOT measured beyond one agreement test (its Novastar Simple Wall demo has zero
errors here too); routing is verified by invariants (3000 random walls) and hand-checked cases, and center-out is an interpretation.
Not done: split walls, fer/3-phase/socapex, fiber/CVT10, H5/other processors, PDF drawing sets, labels, 3D, comp/mask, NovaLCT export/push.
