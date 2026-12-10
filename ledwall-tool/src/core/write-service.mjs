import fs from 'node:fs/promises';
import path from 'node:path';
import { validateChange, BIG_BRIGHTNESS_DROP, SAFETY_DEFAULTS } from './limits.mjs';

const near = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol;
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every write goes: gate -> validate -> ceiling -> backup -> (ramp up in small steps) -> write -> read back -> audit log
// -> keep-or-auto-revert timer. `getSettings()` is read on EVERY call so toggles take effect immediately.
export class WriteService {
  constructor({ driver, dir, getSettings, sleep = realSleep, onAutoRevert = () => {} }) {
    Object.assign(this, { driver, dir, getSettings, sleep, onAutoRevert }); this.timer = null; this.pendingInfo = null;
  }
  cfg() { return { ...SAFETY_DEFAULTS, ...this.getSettings() }; }

  async plan(change) {
    const c = this.cfg();
    const { errors, warnings } = validateChange(change);
    const before = await this.driver.snapshot();
    const cur = { brightness: before.brightness, gamma: before.gamma, displayMode: before.displayMode };
    if ('brightness' in change && !errors.length) {
      if (change.brightness > c.brightnessCeiling) errors.push(`Brightness ceiling is ${c.brightnessCeiling}%. Raise it in Safety settings if intended.`);
      if (typeof cur.brightness === 'number') {
        if (cur.brightness - change.brightness >= BIG_BRIGHTNESS_DROP) warnings.push(`Large drop: ${cur.brightness}% -> ${change.brightness}%.`);
        const steps = this.#rampSteps(cur.brightness, change.brightness, c.maxRaise).length;
        if (steps > 1) warnings.push(`Large increase: will ramp up in ${steps} steps of at most ${c.maxRaise} points.`);
      }
    }
    const diff = Object.keys(change).map((k) => ({ field: k, from: cur[k], to: change[k] }));
    return { ok: !errors.length, errors, warnings, diff, readonlyDriver: this.driver.readonly === true, keepSeconds: c.keepSeconds };
  }

  #rampSteps(from, to, maxRaise) {
    if (typeof from !== 'number' || to <= from + maxRaise) return [to];
    const out = []; for (let v = from + maxRaise; v < to; v += maxRaise) out.push(v); out.push(to); return out;
  }

  async apply(change, { confirmed } = {}) {
    const c = this.cfg();
    if (!c.experimentalWrites) throw new Error('Writes are disabled. Enable experimental writes in Settings first.');
    if (this.driver.readonly) throw new Error('This driver is read-only.');
    if (confirmed !== true) throw new Error('Change was not confirmed.');
    const { errors } = validateChange(change);
    if (errors.length) throw new Error(errors.join('; '));
    if ('brightness' in change && change.brightness > c.brightnessCeiling) throw new Error(`Brightness ceiling is ${c.brightnessCeiling}%.`);
    this.#clearPending();                                   // a new deliberate change accepts the previous one
    const before = await this.driver.snapshot();
    const backup = await this.#backup(before, Object.keys(change));
    let wrote = false, error = null;
    try {
      if ('brightness' in change) {
        const steps = this.#rampSteps(before.brightness, change.brightness, c.maxRaise);
        for (const v of steps.slice(0, -1)) {
          await this.driver.applyChange({ brightness: v });
          await this.sleep(c.rampDelayMs);
          const mid = await this.driver.snapshot();
          if (!near(mid.brightness, v, 1)) throw new Error(`Ramp aborted: wall reports ${mid.brightness}% at step ${v}%`);
        }
      }
      await this.driver.applyChange(change); wrote = true;
    } catch (e) {
      error = e;
      try { await this.#restore(before, Object.keys(change)); } catch {}
    }
    const after = await this.driver.snapshot().catch(() => null);
    const verified = !!after && wrote && Object.keys(change).every((k) =>
      k === 'displayMode' ? after[k] === change[k] : near(after[k], change[k], k === 'brightness' ? 1 : 0.11));
    await this.#log({ action: 'apply', change, backup, wrote, verified, error: error && error.message });
    if (error) throw new Error(`Write failed: ${error.message}. Previous values were restored where possible (backup ${backup}).`);
    const pending = c.keepSeconds > 0 ? this.#startPending(backup, c.keepSeconds) : null;
    return { backup, verified, after, pending, note: verified ? 'Read back matches.' : 'Read back does NOT match. Consider reverting.' };
  }

  // Restore ONLY the fields that were changed. Writing back untouched fields (e.g. display mode after a brightness-only
  // change) would be an unnecessary write to the wall; the audit test enforces this.
  async #restore(snap, keys) {
    const ch = {};
    if (keys.includes('brightness') && typeof snap.brightness === 'number') ch.brightness = snap.brightness;
    if (keys.includes('gamma') && typeof snap.gamma === 'number') ch.gamma = snap.gamma;
    const opts = { exactRestore: true };
    if (keys.includes('displayMode') && typeof snap.displayMode === 'number') opts.restoreDisplayMode = snap.displayMode;  // raw value as read, never a guessed "normal"
    if (!Object.keys(ch).length && opts.restoreDisplayMode === undefined) return;
    await this.driver.applyChange(ch, opts);
  }

  // Keep-or-revert: like an OS display-settings prompt. If nobody confirms, the wall goes back by itself.
  #startPending(backup, seconds) {
    this.#clearPending();
    this.pendingInfo = { backup, expiresAt: Date.now() + seconds * 1000 };
    this.timer = setTimeout(async () => {
      const b = this.pendingInfo?.backup; this.pendingInfo = null; this.timer = null;
      try { await this.#doRevert(b, 'auto-revert'); this.onAutoRevert({ ok: true, backup: b }); }
      catch (e) { this.onAutoRevert({ ok: false, backup: b, error: e.message }); }
    }, seconds * 1000);
    this.timer.unref?.();
    return this.pendingInfo;
  }
  #clearPending() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.pendingInfo = null; }
  keep() { const had = !!this.pendingInfo; this.#clearPending(); return { kept: had }; }
  pending() { return this.pendingInfo; }

  async revert(backupId) { this.#clearPending(); return this.#doRevert(backupId, 'revert'); }
  async #doRevert(backupId, action) {
    const snap = JSON.parse(await fs.readFile(path.join(this.dir, 'backups', `${path.basename(backupId)}.json`), 'utf8'));
    await this.#restore(snap, snap.__changed || ['brightness', 'gamma']);
    await this.#log({ action, backupId });
    return { after: await this.driver.snapshot() };
  }

  async listBackups() { try { return (await fs.readdir(path.join(this.dir, 'backups'))).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort().reverse(); } catch { return []; } }
  async #backup(snap, changed) {
    const id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2, 6);
    await fs.mkdir(path.join(this.dir, 'backups'), { recursive: true });
    await fs.writeFile(path.join(this.dir, 'backups', `${id}.json`), JSON.stringify({ ...snap, __changed: changed }, null, 2));
    return id;
  }
  async #log(entry) { await fs.mkdir(this.dir, { recursive: true }); await fs.appendFile(path.join(this.dir, 'audit.log'), JSON.stringify({ t: new Date().toISOString(), ...entry }) + '\n'); }
}
