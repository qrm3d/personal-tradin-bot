// Staged hardware qualification. Designed so the first on-site run needs no thinking:
//   Stage 1 (always)      connect + read everything, time it, flag anything odd. Only the library's enumeration broadcast is written.
//   Stage 2 (--allow-writes, typed confirmation in the CLI)
//       2a brightness no-op write (byte-exact, zero visible change)   -> proves the write path + read-back
//       2b brightness step DOWN by 3 points, verify, byte-exact restore -> proves real effect + undo
//       2c gamma no-op write
//   A baseline restore ALWAYS runs at the end, and on Ctrl-C. Brightness is never raised above its starting value.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WriteService } from './core/write-service.mjs';
import { percentFromByte, byteFromPercent, exactRestorePercent } from './core/limits.mjs';

const require = createRequire(import.meta.url);
const libVersion = (n) => { try { return require(`${n}/package.json`).version; } catch { return 'unknown'; } };
const sameBrightness = (a, b) => typeof a === 'number' && typeof b === 'number' && byteFromPercent(exactRestorePercent(a)) === byteFromPercent(exactRestorePercent(b));

export async function runHwCheck({ driver, address, allowWrites = false, dir, log = () => {}, sleep }) {
  const report = { startedAt: new Date().toISOString(), address, allowWrites, versions: { node: process.version, '@novastar/net': libVersion('@novastar/net'), '@novastar/screen': libVersion('@novastar/screen'), '@novastar/codec': libVersion('@novastar/codec') }, checks: [], restored: null };
  const check = (name, status, detail = '') => { report.checks.push({ name, status, detail }); log(`[${status.padEnd(4)}] ${name}${detail ? ' - ' + detail : ''}`); return status === 'PASS'; };
  let base = null, svc = null;
  try {
    const t0 = Date.now();
    try { await driver.connect(address); check('connect + enumerate', 'PASS', `${Date.now() - t0} ms`); }
    catch (e) { check('connect + enumerate', 'FAIL', e.message); return finish(); }
    const t1 = Date.now(); base = await driver.snapshot(); report.baseline = base;
    check('read snapshot', 'PASS', `${Date.now() - t1} ms`);
    check('device found', base.devices.length ? 'PASS' : 'FAIL', base.devices.map((d) => `model ${d.model}${d.name ? ' ' + d.name : ''}`).join(', ') || 'none');
    check('screen layout found', base.screens.length ? 'PASS' : 'WARN', base.screens.length ? `${base.screens.length} screen(s)` : `none configured${base.configError ? ' (' + base.configError + ')' : ''}; write tests need a screen and will be skipped`);
    for (const f of ['brightness', 'gamma', 'displayMode']) check(`read ${f}`, typeof base[f] === 'number' ? 'PASS' : 'WARN', JSON.stringify(base[f]));

    if (!allowWrites) { check('write tests', 'SKIP', 'run again with --allow-writes when ready'); return finish(); }
    if (driver.readonly) { check('write tests', 'SKIP', 'driver is read-only'); return finish(); }
    if (!base.screens.length || typeof base.brightness !== 'number') { check('write tests', 'SKIP', 'no screen / brightness not readable'); return finish(); }

    // brightness can never be raised above where it started; keepSeconds 0 because this harness restores itself
    svc = new WriteService({ driver, dir, sleep, getSettings: () => ({ experimentalWrites: true, keepSeconds: 0, brightnessCeiling: base.brightness, maxRaise: 5 }) });

    await driver.applyChange({ brightness: base.brightness }, { exactRestore: true });
    let s = await driver.snapshot();
    check('2a brightness no-op write', sameBrightness(s.brightness, base.brightness) ? 'PASS' : 'FAIL', `before ${base.brightness}% after ${s.brightness}%`);

    if (base.brightness >= 3) {
      const target = Math.max(0, base.brightness - 3);
      const r = await svc.apply({ brightness: target }, { confirmed: true });
      check('2b brightness step down by 3', r.verified ? 'PASS' : 'FAIL', `target ${target}% read back ${r.after?.brightness}%`);
      await svc.revert(r.backup);
      s = await driver.snapshot();
      check('2b byte-exact restore', sameBrightness(s.brightness, base.brightness) ? 'PASS' : 'FAIL', `restored ${s.brightness}% (started ${base.brightness}%)`);
    } else check('2b brightness step down', 'SKIP', 'brightness already below 3%');

    if (typeof base.gamma === 'number') {
      await driver.applyChange({ gamma: base.gamma }); s = await driver.snapshot();
      check('2c gamma no-op write', Math.abs(s.gamma - base.gamma) < 0.01 ? 'PASS' : 'FAIL', `before ${base.gamma} after ${s.gamma}`);
    }
  } catch (e) { check('unexpected error', 'FAIL', e.message); }
  return finish();

  async function finish() {
    if (base && allowWrites && !driver.readonly && typeof base.brightness === 'number') {
      try { await driver.applyChange({ brightness: base.brightness, ...(typeof base.gamma === 'number' ? { gamma: base.gamma } : {}) }, { exactRestore: true }); const s = await driver.snapshot(); report.restored = sameBrightness(s.brightness, base.brightness); log(`baseline restore: ${report.restored ? 'OK' : 'MISMATCH'}`); }
      catch (e) { report.restored = false; log('baseline restore FAILED: ' + e.message); }
    }
    report.finishedAt = new Date().toISOString();
    report.summary = { pass: report.checks.filter((c) => c.status === 'PASS').length, fail: report.checks.filter((c) => c.status === 'FAIL').length, warn: report.checks.filter((c) => c.status === 'WARN').length, skip: report.checks.filter((c) => c.status === 'SKIP').length };
    if (dir) { await fs.mkdir(dir, { recursive: true }); report.file = path.join(dir, `hwcheck-${report.startedAt.replace(/[:.]/g, '-')}.json`); await fs.writeFile(report.file, JSON.stringify(report, null, 2)); }
    await driver.close().catch(() => {});
    return report;
  }
}
