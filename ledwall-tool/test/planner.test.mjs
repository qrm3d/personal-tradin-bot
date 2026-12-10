import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseLedwall, serializeLedwall, newProject, newWall, enabledCells } from '../src/planner/model.mjs';
import { analyze, portCapacity, circuitCapacity } from '../src/planner/analysis.mjs';
import { dataCableCsv, powerCsv, dataMapSvg } from '../src/planner/exports.mjs';
import { compareWallToLive } from '../src/planner/compare.mjs';
import { FakeDevice } from '../src/sim/fake-device.mjs';
import { NovaStarReadOnlyDriver } from '../src/core/novastar-driver.mjs';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const FILES = ['Novastar_Simple_Wall.ledwall', 'Novastar_Concert_Stage.ledwall', 'Brompton_Simple_Wall.ledwall', 'Demo_Arena_Set.ledwall'];

function simple(over = {}) {
  const p = newProject('t'); const panelId = 'p1', procId = 'x1';
  p.panelTypes.push({ id: panelId, spec: { mfr: 'T', name: 'Test 168', pxW: 168, pxH: 168, wMax: 135, wAvg: 45, maxPerPort: 0, maxPerPowerLink: 0, kg: 8, mmW: 500, mmH: 500, mmD: 88 } });
  p.processors.push({ id: procId, name: 'VX400 Pro', number: '1', model: 'novaVX400Pro', inputW: 1920, inputH: 1080, portPixelsOverride: 0 });
  p.walls.push(newWall({ name: 'Main', cols: 10, rows: 6, panelTypeID: panelId, processorID: procId, ...over }));
  return p;
}

test('hand-checked capacity: 168x168 at 60Hz 8-bit = 23 panels/port; 10-bit halves capacity; 120Hz halves too', () => {
  const p = simple(); const a = analyze(p);
  assert.equal(portCapacity(p, p.processors[0], { portPixels: 650000, halfAbove8Bit: true }), 650000);
  assert.equal(a.walls[0].dataCap, 23);
  p.settings.bitDepth = 10; assert.equal(analyze(p).walls[0].dataCap, 11);   // floor(325000/28224)
  p.settings.bitDepth = 8; p.settings.frameRate = 120; assert.equal(analyze(p).walls[0].dataCap, 11);
});

test('hand-checked power: 208V x 20A x 0.8 / 135W = 24 panels/circuit; 24 panels = 15.58 A passes, 25 would not', () => {
  const p = simple(); assert.equal(circuitCapacity(p, p.panelTypes[0].spec), 24);
  const a = analyze(p); assert.ok(a.walls[0].powerRuns.every((r) => r.panels <= 24));
  assert.ok(Math.abs(24 * 135 / 208 - 15.576) < 0.01);
});

test('10x6 on a VX400 Pro: 3 ports, 20 panels each, 86.8% load, no errors', () => {
  const a = analyze(simple());
  assert.equal(a.summary.error, 0, JSON.stringify(a.issues));
  const pr = a.processors[0]; assert.equal(pr.needed, 3); assert.deepEqual(pr.ports.map((x) => x.panels), [20, 20, 20]);
  assert.equal(pr.ports[0].load, 86.8); assert.equal(pr.pixelsUsed, 60 * 28224);
});

test('checks fire: too many ports, too many pixels, bad input, canvas overflow, missing panel, unassigned processor, ceiling cases', () => {
  let p = simple({ cols: 30, rows: 12 }); let a = analyze(p);   // 360 panels, 10.16M px
  assert.ok(a.issues.some((i) => /Needs \d+ ports; VX400 Pro has 4/.test(i.message)));
  assert.ok(a.issues.some((i) => /Pixel load .* exceeds VX400 Pro capacity/.test(i.message)));
  p = simple(); p.processors[0].inputW = 5000; assert.ok(analyze(p).issues.some((i) => /exceeds model max/.test(i.message)));
  p = simple({ canvasX: 1000 }); assert.ok(analyze(p).issues.some((i) => /does not fit/.test(i.message)));
  p = simple({ panelTypeID: null }); assert.ok(analyze(p).issues.some((i) => /No panel type/.test(i.message)));
  p = simple({ processorID: null }); assert.ok(analyze(p).issues.some((i) => /Not assigned to a processor/.test(i.message)));
  p = simple(); p.panelTypes[0].spec.pxW = 900; p.panelTypes[0].spec.pxH = 900; assert.ok(analyze(p).issues.some((i) => /exceeds a port's capacity/.test(i.message)));
  p = simple(); p.walls[0].data = { custom: true, pattern: {}, runs: [{ cells: [{ c: 0, r: 0 }], port: 0 }] };
  const b = analyze(p); assert.ok(b.issues.some((i) => /have no data connection/.test(i.message)));
});

test('unknown processor models degrade to warnings, never silent defaults', () => {
  const p = simple(); p.processors[0].model = 'brompton_SX40';
  const a = analyze(p); assert.ok(a.issues.some((i) => /not in this catalog/.test(i.message) && i.level === 'warning'));
});

for (const f of FILES) test(`fixture ${f}: parses, round-trips, analyzes without throwing, wiring invariants hold`, () => {
  const { project } = parseLedwall(fx(f));
  const again = parseLedwall(serializeLedwall(project)).project; assert.deepEqual(again.walls.map((w) => w.id), project.walls.map((w) => w.id));
  const a = analyze(project);
  for (const wr of a.walls) { const cells = new Set(); for (const r of wr.dataRuns) { assert.ok(r.panels <= wr.dataCap); for (const c of r.cells) { assert.ok(!cells.has(`${c.c},${c.r}`)); cells.add(`${c.c},${c.r}`); } } }
});

test("AGREEMENT: the reference app's own 'Novastar Simple Wall' demo analyses with zero errors here too", () => {
  const a = analyze(parseLedwall(fx('Novastar_Simple_Wall.ledwall')).project);
  assert.equal(a.summary.error, 0, JSON.stringify(a.issues));
});

test('parse rejects garbage and unknown keys survive a round trip', () => {
  assert.throws(() => parseLedwall('nope'), /JSON/); assert.throws(() => parseLedwall('{"a":1}'), /no walls/);
  const { project } = parseLedwall(JSON.stringify({ walls: [], mysteryFutureKey: { x: 1 } }));
  assert.deepEqual(JSON.parse(serializeLedwall(project)).mysteryFutureKey, { x: 1 });
});

test('exports: CSV rows match runs; SVG labels every panel; CSV escapes', () => {
  const p = simple(); const a = analyze(p);
  const csv = dataCableCsv(p, a).trim().split('\n'); assert.equal(csv.length, 1 + 3);
  assert.match(csv[1], /^VX400 Pro,1,Main,1,20,564480,/);
  assert.equal(powerCsv(p, a).trim().split('\n').length, 1 + a.walls[0].powerRuns.length);
  const svg = dataMapSvg(p, a.walls[0], p.walls[0]); assert.equal((svg.match(/<rect x=/g) || []).length, 60);
  p.walls[0].name = 'A, "B"'; assert.match(dataCableCsv(p, analyze(p)), /"A, ""B"""/);
});

test('compare never reports "undefined": missing live fields become one clear warning', () => {
  const p = simple(); const a = analyze(p);
  const r = compareWallToLive(p, p.walls[0], a.walls[0], { screens: [{ index: 0, width: 1920 }] });
  assert.equal(r.length, 1); assert.equal(r[0].level, 'warning'); assert.ok(!JSON.stringify(r).includes('undefined'));
});

test('PLAN vs LIVE against the simulated wall: mismatches are reported, a matching plan says ok', async () => {
  const dev = FakeDevice.withWall(); const port = await dev.listen();
  try {
    const d = new NovaStarReadOnlyDriver(); await d.connect(`127.0.0.1:${port}`); const snap = await d.snapshot();
    let p = simple({ cols: 4, rows: 3 }); p.panelTypes[0].spec.pxW = 128; p.panelTypes[0].spec.pxH = 128;
    p.walls[0].data.pattern.maxPerRun = 8; p.walls[0].data.pattern.preset = 'snakeH';
    let a = analyze(p); let res = compareWallToLive(p, p.walls[0], a.walls[0], snap);
    assert.deepEqual(res.map((r) => r.level), ['ok'], JSON.stringify(res));
    p.walls[0].cols = 5; a = analyze(p); res = compareWallToLive(p, p.walls[0], a.walls[0], snap);
    assert.ok(res.some((r) => r.level === 'error' && r.field === 'columns'));
    p.walls[0].cols = 4; p.panelTypes[0].spec.pxW = 168; a = analyze(p);
    assert.ok(compareWallToLive(p, p.walls[0], a.walls[0], snap).some((r) => r.field === 'pixels per cabinet'));
    assert.equal(compareWallToLive(p, p.walls[0], a.walls[0], { screens: [], configError: 'x' })[0].level, 'warning');
    await d.close();
  } finally { await dev.close(); }
});
