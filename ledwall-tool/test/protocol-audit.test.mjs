import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeDevice } from '../src/sim/fake-device.mjs';
import { NovaStarReadOnlyDriver } from '../src/core/novastar-driver.mjs';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';

async function withDevice(opts, fn) {
  const dev = opts.wall === false ? new FakeDevice(opts) : FakeDevice.withWall(opts); const port = await dev.listen();
  try { await fn(dev, `127.0.0.1:${port}`); } finally { await dev.close(); }
}

test('REAL driver + REAL library connect to a simulated VX600 and enumerate it', async () => {
  await withDevice({}, async (dev, addr) => {
    const d = new NovaStarReadOnlyDriver(); await d.connect(addr);
    const snap = await d.snapshot();
    assert.equal(snap.devices.length, 1);
    assert.equal(snap.devices[0].model, 25102);
    assert.equal(snap.screens.length, 1);
    assert.ok(Math.abs(snap.brightness - 72.16) < 0.1, `brightness ${JSON.stringify(snap.brightness)}`);
    assert.ok(Math.abs(snap.gamma - 2.8) < 0.01);
    assert.ok(dev.trace.length < 300, `request storm: ${dev.trace.length}`);
    await d.close();
  });
});

test('PROTOCOL AUDIT: the read-only driver performs no writes except the broadcast SetSortOrder enumeration step', async () => {
  await withDevice({}, async (dev, addr) => {
    const d = new NovaStarReadOnlyDriver(); await d.connect(addr); await d.snapshot(); await d.close();
    const writes = dev.trace.filter((t) => t.io === 'W');
    assert.ok(writes.length >= 1);
    for (const w of writes) {
      assert.equal(w.address, 0x01000000, `unexpected write to 0x${w.address.toString(16)}`);
      assert.equal(w.broadcast, true);
      assert.equal(w.length, 1);
    }
  });
});

test('runaway device: connect fails fast with a clear error instead of hanging', async () => {
  await withDevice({ runaway: true }, async (_dev, addr) => {
    const d = new NovaStarReadOnlyDriver({ connectTimeoutMs: 1500 });
    const t0 = Date.now();
    await assert.rejects(() => d.connect(addr), /timed out/);
    assert.ok(Date.now() - t0 < 6000);
  });
});

test('no device answering: connect completes with zero devices, not a hang', async () => {
  await withDevice({ deviceCount: 0, wall: false }, async (_dev, addr) => {
    const d = new NovaStarReadOnlyDriver({ connectTimeoutMs: 8000 });
    await d.connect(addr); assert.equal((await d.snapshot()).devices.length, 0); await d.close();
  });
});

test('wire-level: a 50% brightness write puts byte 128 at register 0x02000001 of the right card; readback decodes', async () => {
  await withDevice({}, async (dev, addr) => {
    const d = new NovaStarWriteDriver(); await d.connect(addr);
    const s = d.session;
    await s.SetGlobalBrightness(0, 0, 0, false, Math.ceil(50 * 255 / 100));   // same formula the library's WriteBrightness uses
    assert.equal(dev.peek(33554433, 1, [0, 1, 0, 0])[0], 128);
    assert.equal(Math.round(await s.ReadGlobalBrightness(0, 0, 0) * 1e4 / 255) / 100, 50.2);
    await d.close();
  });
});
