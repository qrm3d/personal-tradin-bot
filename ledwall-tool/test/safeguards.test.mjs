import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MockDriver } from '../src/core/mock-driver.mjs';
import { WriteService } from '../src/core/write-service.mjs';
import { FakeDevice } from '../src/sim/fake-device.mjs';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';
import { percentFromByte, byteFromPercent, exactRestorePercent } from '../src/core/limits.mjs';

test('byte-exact restore round-trips ALL 256 brightness bytes (naive read->write does not)', () => {
  let naiveBad = 0;
  for (let b = 0; b <= 255; b++) {
    assert.equal(byteFromPercent(exactRestorePercent(percentFromByte(b))), b, `byte ${b}`);
    if (byteFromPercent(percentFromByte(b)) !== b) naiveBad++;
  }
  assert.equal(naiveBad, 125, 'documents the drift this fix prevents');
});

async function mk(extra = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lwt-'));
  const driver = new MockDriver({ writable: true }); await driver.connect();
  const settings = { experimentalWrites: true, keepSeconds: 0, ...extra };
  const reverted = [];
  const svc = new WriteService({ driver, dir, getSettings: () => settings, sleep: async () => {}, onAutoRevert: (r) => reverted.push(r) });
  return { dir, driver, settings, svc, reverted };
}

test('restore never ratchets: 20 apply/revert cycles leave brightness exactly where it started', async () => {
  const t = await mk(); const start = t.driver.state.brightness;
  for (let i = 0; i < 20; i++) { const r = await t.svc.apply({ brightness: 40 }, { confirmed: true }); await t.svc.revert(r.backup); }
  assert.equal(t.driver.state.brightness, start);
});

test('ceiling blocks raising brightness above the limit, in plan and in apply', async () => {
  const t = await mk({ brightnessCeiling: 60 });
  assert.equal((await t.svc.plan({ brightness: 80 })).ok, false);
  await assert.rejects(() => t.svc.apply({ brightness: 80 }, { confirmed: true }), /ceiling/);
  await t.svc.apply({ brightness: 55 }, { confirmed: true });
});

test('large increases ramp in steps (never jump from dim to full in one write)', async () => {
  const t = await mk({ maxRaise: 25 }); t.driver.state.brightness = 10;
  const seen = []; const orig = t.driver.applyChange.bind(t.driver);
  t.driver.applyChange = async (c, o) => { if ('brightness' in c) seen.push(c.brightness); return orig(c, o); };
  assert.ok((await t.svc.plan({ brightness: 100 })).warnings.some((w) => /ramp/.test(w)));
  await t.svc.apply({ brightness: 100 }, { confirmed: true });
  assert.deepEqual(seen, [35, 60, 85, 100]);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] - seen[i - 1] <= 25);
});

test('ramp aborts and restores if the wall does not follow a step', async () => {
  const t = await mk({ maxRaise: 25 }); t.driver.state.brightness = 10;
  const orig = t.driver.applyChange.bind(t.driver); let n = 0;
  t.driver.applyChange = async (c, o) => { if (o?.exactRestore) return orig(c, o); n++; if (n === 2) return; return orig(c, o); }; // step 2 silently ignored
  await assert.rejects(() => t.svc.apply({ brightness: 100 }, { confirmed: true }), /Ramp aborted/);
  assert.ok(Math.abs(t.driver.state.brightness - 10) < 0.5, `ended at ${t.driver.state.brightness}`);
});

test('keep-or-revert: unconfirmed change auto-reverts; keep() makes it stick', async () => {
  let t = await mk({ keepSeconds: 0.15 });
  const start = t.driver.state.brightness;
  const r = await t.svc.apply({ brightness: 30 }, { confirmed: true });
  assert.ok(r.pending && t.svc.pending());
  await new Promise((res) => setTimeout(res, 400));
  assert.equal(t.driver.state.brightness, start); assert.equal(t.reverted[0].ok, true); assert.equal(t.svc.pending(), null);
  t = await mk({ keepSeconds: 0.15 });
  await t.svc.apply({ brightness: 30 }, { confirmed: true }); assert.equal(t.svc.keep().kept, true);
  await new Promise((res) => setTimeout(res, 400));
  assert.ok(Math.abs(t.driver.state.brightness - 30) < 0.5); assert.equal(t.reverted.length, 0);
});

// ---- the whole stack: WriteService -> NovaStarWriteDriver -> real library -> TCP -> fake 12-cabinet, 2-port wall ----
test('E2E on simulated wall: apply writes only brightness/gamma registers to every card; revert is byte-exact', async () => {
  const dev = FakeDevice.withWall(); const port = await dev.listen();
  try {
    const driver = new NovaStarWriteDriver(); await driver.connect(`127.0.0.1:${port}`);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lwt-'));
    const svc = new WriteService({ driver, dir, getSettings: () => ({ experimentalWrites: true, keepSeconds: 0 }), sleep: async () => {} });
    const base = await driver.snapshot();
    assert.equal(base.screens.length, 1);
    dev.trace.length = 0;
    for (let i = 0; i < 5; i++) { const r = await svc.apply({ brightness: 40, gamma: 2.2 }, { confirmed: true }); assert.equal(r.verified, true); await svc.revert(r.backup); }
    const writes = dev.trace.filter((t) => t.io === 'W');
    const addrs = new Set(writes.map((w) => w.address));
    for (const a of addrs) assert.ok([33554433, 33554432].includes(a), `unexpected write to 0x${a.toString(16)}`);
    assert.ok(writes.every((w) => w.deviceType === 1), 'writes must target receiving cards only');
    assert.ok(writes.every((w) => w.broadcast), 'library broadcasts brightness/gamma, so only read-back can prove it landed');
    const after = await driver.snapshot();
    assert.equal(after.brightness, base.brightness, 'no drift after 5 apply/revert cycles');
    assert.equal(after.gamma, base.gamma);
    const cardBytes = new Set(dev.cards.map((c) => dev.peek(33554433, 1, c)[0]));
    assert.deepEqual([...cardBytes], [184], 'all 16 cards back at the original byte');
    assert.equal(dev.cards.length, 16);
    await driver.close();
  } finally { await dev.close(); }
});
