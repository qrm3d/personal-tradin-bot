import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Settings, Presets, buildDiagnostics } from '../src/core/stores.mjs';

test('experimental writes default OFF and persist; garbage coerces to off', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lwt-'));
  assert.equal((await new Settings(dir).load()).get().experimentalWrites, false);
  const s = await new Settings(dir).load(); await s.set({ experimentalWrites: true });
  assert.equal((await new Settings(dir).load()).get().experimentalWrites, true);
  await fs.writeFile(path.join(dir, 'settings.json'), '{"experimentalWrites":"yes"}');
  assert.equal((await new Settings(dir).load()).get().experimentalWrites, false);
});
test('presets validate and round-trip', async () => {
  const p = new Presets(await fs.mkdtemp(path.join(os.tmpdir(), 'lwt-')));
  await p.save('Show', { brightness: 60, gamma: 2.4 });
  await assert.rejects(() => p.save('Bad', { brightness: 500 }), /0-100/);
  await assert.rejects(() => p.save('', { brightness: 5 }), /name/);
  assert.equal((await p.list()).length, 1);
  assert.equal((await p.remove('Show')).length, 0);
});
test('diagnostics tolerate missing log', async () => {
  const d = await buildDiagnostics({ dir: '/nonexistent-dir', snapshot: { a: 1 }, versions: { app: 'x' } });
  assert.equal(d.snapshot.a, 1); assert.equal(d.auditLogTail, '');
});
