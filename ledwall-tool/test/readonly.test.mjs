import test from 'node:test';
import assert from 'node:assert/strict';
import { NovaStarReadOnlyDriver } from '../src/core/novastar-driver.mjs';
import { MockDriver } from '../src/core/mock-driver.mjs';
import { DeviceService } from '../src/core/service.mjs';

const WRITE_LIKE = /^(write|set|save|send|reset|factory|flash|upload|update|apply|delete|remove)/i;

test('drivers declare readonly and expose no write-like methods', () => {
  for (const D of [NovaStarReadOnlyDriver]) {
    const d = new D();
    assert.equal(d.readonly, true);
    const names = Object.getOwnPropertyNames(D.prototype).filter((n) => n !== 'constructor');
    assert.deepEqual(names.filter((n) => WRITE_LIKE.test(n)), [], `${D.name} has write-like methods`);
  }
});

test('novastar driver source never calls write APIs', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/core/novastar-driver.mjs', import.meta.url), 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /\.(Write\w*|save|FactoryReset|SendRemoveDeadPixels|WriteRGBVBrightness)\s*\(/);
});

test('service round-trips with mock driver', async () => {
  const s = new DeviceService(new MockDriver());
  const [addr] = await s.discover();
  const snap = await s.open(addr);
  assert.equal(snap.mock, true);
  assert.ok(Math.abs(snap.brightness - 72.16) < 0.01);
  await s.close();
  await assert.rejects(() => s.refresh(), /not connected/);
});
