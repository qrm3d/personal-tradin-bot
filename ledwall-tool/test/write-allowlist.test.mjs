import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';
import { MockDriver } from '../src/core/mock-driver.mjs';
import { WriteService } from '../src/core/write-service.mjs';
import { validateChange } from '../src/core/limits.mjs';

test('write driver calls only the three allowed library writers', async () => {
  const src = await fs.readFile(new URL('../src/core/novastar-write-driver.mjs', import.meta.url), 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const used = [...new Set([...code.matchAll(/\bc\.([A-Z]\w*)\(/g)].map((m) => m[1]))].sort();
  assert.deepEqual(used, ['WriteBrightness', 'WriteDisplayMode', 'WriteGamma']);
  assert.doesNotMatch(code, /FactoryReset|\.save\(|RemoveDeadPixels|sendNcp|WriteRGBV/);
  assert.equal(new NovaStarWriteDriver().readonly, false);
});

test('validation rejects out-of-range and unknown fields', () => {
  assert.ok(validateChange({ brightness: 101 }).errors.length);
  assert.ok(validateChange({ brightness: -1 }).errors.length);
  assert.ok(validateChange({ gamma: 9 }).errors.length);
  assert.ok(validateChange({ displayMode: 64 }).errors.length);   // OEFreeze not allowed
  assert.ok(validateChange({ factoryReset: true }).errors.length);
  assert.ok(validateChange({}).errors.length);
  assert.equal(validateChange({ brightness: 50, gamma: 2.2 }).errors.length, 0);
});

async function setup({ experimental = true, writable = true, extra = {} } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lwt-'));
  const driver = new MockDriver({ writable }); await driver.connect();
  const settings = { experimentalWrites: experimental, keepSeconds: 0, ...extra };
  return { dir, driver, settings, svc: new WriteService({ driver, dir, getSettings: () => settings, sleep: async () => {} }) };
}

test('gate: refuses unless experimental on, writable driver, and confirmed', async () => {
  let t = await setup({ experimental: false });
  await assert.rejects(() => t.svc.apply({ brightness: 50 }, { confirmed: true }), /disabled/);
  t = await setup({ writable: false });
  await assert.rejects(() => t.svc.apply({ brightness: 50 }, { confirmed: true }), /read-only/);
  t = await setup();
  await assert.rejects(() => t.svc.apply({ brightness: 50 }), /not confirmed/);
  assert.equal((await t.driver.snapshot()).brightness, 72.16);       // nothing changed
  assert.deepEqual(await t.svc.listBackups(), []);
});

test('apply: backs up first, writes, verifies, logs; revert restores', async () => {
  const t = await setup();
  const plan = await t.svc.plan({ brightness: 30 });
  assert.equal(plan.ok, true); assert.ok(plan.warnings.some((w) => /Large drop/.test(w)));
  const r = await t.svc.apply({ brightness: 30, gamma: 2.2 }, { confirmed: true });
  assert.equal(r.verified, true);
  assert.ok(Math.abs((await t.driver.snapshot()).brightness - 30) < 0.5);
  const backups = await t.svc.listBackups(); assert.equal(backups.length, 1);
  const saved = JSON.parse(await fs.readFile(path.join(t.dir, 'backups', backups[0] + '.json'), 'utf8'));
  assert.equal(saved.brightness, 72.16);
  await t.svc.revert(r.backup);
  const s = await t.driver.snapshot(); assert.equal(s.brightness, 72.16); assert.equal(s.gamma, 2.8);
  assert.match(await fs.readFile(path.join(t.dir, 'audit.log'), 'utf8'), /"action":"apply"[\s\S]*"action":"revert"/);
});

test('test pattern then restore returns the exact raw mode that was read', async () => {
  const t = await setup();
  const r = await t.svc.apply({ displayMode: 5 }, { confirmed: true });
  assert.equal((await t.driver.snapshot()).displayMode, 5);
  await t.svc.revert(r.backup);
  assert.equal((await t.driver.snapshot()).displayMode, 11);
});

test('failed write is reported, backup kept, nothing claimed applied', async () => {
  const t = await setup(); t.driver.failWrites = true;
  await assert.rejects(() => t.svc.apply({ brightness: 10 }, { confirmed: true }), /Write failed/);
  assert.equal((await t.svc.listBackups()).length, 1);
  assert.match(await fs.readFile(path.join(t.dir, 'audit.log'), 'utf8'), /"wrote":false/);
});
