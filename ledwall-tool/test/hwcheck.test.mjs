import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FakeDevice } from '../src/sim/fake-device.mjs';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';
import { NovaStarReadOnlyDriver } from '../src/core/novastar-driver.mjs';
import { runHwCheck } from '../src/hwcheck.mjs';

async function run(devOpts, { allowWrites, readonly, faults } = {}) {
  const dev = devOpts.wall === false ? new FakeDevice(devOpts) : FakeDevice.withWall(devOpts); Object.assign(dev.faults, faults || {});
  const port = await dev.listen(); const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lwt-'));
  try {
    const driver = readonly ? new NovaStarReadOnlyDriver({ connectTimeoutMs: 8000 }) : new NovaStarWriteDriver({ connectTimeoutMs: 8000 });
    const report = await runHwCheck({ driver, address: `127.0.0.1:${port}`, allowWrites, dir, sleep: async () => {} });
    return { report, dev };
  } finally { await dev.close(); }
}
const status = (r, name) => r.checks.find((c) => c.name.startsWith(name))?.status;

test('hwcheck stage 1 (read-only) passes on a healthy simulated wall and writes nothing but enumeration', async () => {
  const { report, dev } = await run({}, { readonly: true });
  assert.equal(report.summary.fail, 0); assert.equal(status(report, 'device found'), 'PASS'); assert.equal(status(report, 'write tests'), 'SKIP');
  assert.ok(dev.trace.filter((t) => t.io === 'W').every((t) => t.address === 0x01000000));
});

test('hwcheck stage 2 passes end-to-end on the simulated wall and ends exactly at baseline', async () => {
  const { report, dev } = await run({}, { allowWrites: true });
  for (const n of ['2a', '2b brightness step', '2b byte-exact', '2c']) assert.equal(status(report, n), 'PASS', n);
  assert.equal(report.restored, true);
  assert.deepEqual([...new Set(dev.cards.map((c) => dev.peek(33554433, 1, c)[0]))], [184]);
  assert.ok(await fs.stat(report.file));
});

test('hwcheck NEVER raises brightness above the starting value (every brightness write the device saw is <= baseline)', async () => {
  const { dev } = await run({ brightnessByte: 100 }, { allowWrites: true });
  const writes = dev.trace.filter((x) => x.io === 'W' && x.address === 33554433);
  assert.ok(writes.length >= 3, 'expected no-op, step-down and restore writes');
  for (const w of writes) assert.ok(parseInt(w.value, 16) <= 100, `wrote byte ${parseInt(w.value, 16)} > baseline 100`);
  assert.equal(dev.peek(33554433, 1, dev.cards[0])[0], 100);
});

test('hwcheck detects a device that ignores writes (reports FAIL, still restores/exits cleanly)', async () => {
  const { report } = await run({}, { allowWrites: true, faults: { ignoreWrites: true } });
  assert.ok(report.summary.fail >= 1);
  assert.equal(status(report, '2b brightness step'), 'FAIL');
});

test('hwcheck with no screen configured skips writes with a clear reason', async () => {
  const { report } = await run({ wall: false }, { allowWrites: true });
  assert.equal(status(report, 'connect'), 'PASS'); assert.equal(status(report, 'screen layout'), 'WARN'); assert.equal(status(report, 'write tests'), 'SKIP');
});
