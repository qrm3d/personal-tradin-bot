import test from 'node:test';
import assert from 'node:assert/strict';
import { newWall, enabledCells } from '../src/planner/model.mjs';
import { generate, SHAPES, resolveRuns } from '../src/planner/routing.mjs';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const wiring = (preset, start, chunk, maxPerRun = 0) => ({ custom: false, runs: [], pattern: { preset, start, chunk, maxPerRun } });
const key = (c) => `${c.c},${c.r}`;

test('PROPERTY: every preset x start x chunk covers every enabled panel exactly once and never exceeds the cap (3000 random walls)', () => {
  const r = rng(42); const presets = Object.keys(SHAPES); const starts = ['auto', 'bottomLeft', 'bottomRight', 'topLeft', 'topRight']; const chunks = ['lines', 'fill', 'balanced'];
  for (let n = 0; n < 3000; n++) {
    const cols = 1 + Math.floor(r() * 14), rows = 1 + Math.floor(r() * 14);
    const disabled = []; for (let c = 0; c < cols; c++) for (let rr = 0; rr < rows; rr++) if (r() < 0.1) disabled.push({ c, r: rr });
    const wall = newWall({ cols, rows, disabled, rigging: r() < 0.5 ? 'flown' : 'ground' });
    const cap = 1 + Math.floor(r() * 30);
    const w = wiring(presets[n % presets.length], starts[Math.floor(r() * 5)], chunks[Math.floor(r() * 3)], r() < 0.3 ? 1 + Math.floor(r() * 10) : 0);
    const runs = generate(wall, w, cap);
    const eff = w.pattern.maxPerRun > 0 ? Math.min(cap, w.pattern.maxPerRun) : cap;
    const seen = new Map(); for (const run of runs) { assert.ok(run.length >= 1 && run.length <= eff, `run length ${run.length} vs cap ${eff} (${JSON.stringify(w.pattern)})`); for (const c of run) seen.set(key(c), (seen.get(key(c)) || 0) + 1); }
    const want = enabledCells(wall);
    assert.equal(seen.size, want.length, `coverage ${JSON.stringify({ cols, rows, w })}`);
    for (const c of want) assert.equal(seen.get(key(c)), 1, `panel ${key(c)} count`);
  }
});

test('PROPERTY: on full walls, non-raster runs are physically continuous (each step moves one panel)', () => {
  const r = rng(7);
  for (const preset of Object.keys(SHAPES).filter((p) => !SHAPES[p].serpentine === false)) {
    for (let n = 0; n < 150; n++) {
      const wall = newWall({ cols: 2 + Math.floor(r() * 10), rows: 2 + Math.floor(r() * 10) });
      const cap = 3 + Math.floor(r() * 25);
      for (const run of generate(wall, wiring(preset, 'auto', ['lines', 'fill', 'balanced'][n % 3]), cap)) {
        for (let i = 1; i < run.length; i++) assert.equal(Math.abs(run[i].c - run[i - 1].c) + Math.abs(run[i].r - run[i - 1].r), 1, `${preset} discontinuity in ${wall.cols}x${wall.rows} cap ${cap}`);
      }
    }
  }
});

test('hand-checked: 10x6 wall, cap 23 -> recommend picks horizontal whole lines, 3 runs of 20', () => {
  const wall = newWall({ cols: 10, rows: 6 });
  const runs = generate(wall, wiring('recommend', 'auto', 'lines'), 23);
  assert.deepEqual(runs.map((x) => x.length), [20, 20, 20]);
});

test('hand-checked: ground auto start is bottom-left, flown is top-left', () => {
  const g = generate(newWall({ cols: 3, rows: 3, rigging: 'ground' }), wiring('snakeV', 'auto', 'fill'), 99)[0][0];
  const f = generate(newWall({ cols: 3, rows: 3, rigging: 'flown' }), wiring('snakeV', 'auto', 'fill'), 99)[0][0];
  assert.deepEqual(g, { c: 0, r: 0 }); assert.deepEqual(f, { c: 0, r: 2 });
});

test('snake reverses alternate lines; raster does not', () => {
  const w = newWall({ cols: 2, rows: 3 });
  assert.deepEqual(generate(w, wiring('snakeV', 'bottomLeft', 'fill'), 99)[0].map(key), ['0,0', '0,1', '0,2', '1,2', '1,1', '1,0']);
  assert.deepEqual(generate(w, wiring('rasterV', 'bottomLeft', 'fill'), 99)[0].map(key), ['0,0', '0,1', '0,2', '1,0', '1,1', '1,2']);
});

test('cap below 1 yields no runs; custom runs drop disabled/out-of-bounds cells', () => {
  assert.deepEqual(generate(newWall(), wiring('recommend', 'auto', 'lines'), 0), []);
  const wall = newWall({ cols: 2, rows: 2, disabled: [{ c: 1, r: 1 }] });
  const rr = resolveRuns(wall, { custom: true, runs: [{ cells: [{ c: 0, r: 0 }, { c: 1, r: 1 }, { c: 9, r: 9 }], port: 3 }], pattern: {} }, 5);
  assert.deepEqual(rr[0].cells, [{ c: 0, r: 0 }]); assert.equal(rr[0].port, 3);
});
