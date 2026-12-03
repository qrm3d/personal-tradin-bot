import fs from 'node:fs/promises';
import path from 'node:path';
import { validateChange, SAFETY_DEFAULTS } from './limits.mjs';

async function readJson(f, dflt) { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return dflt; } }
async function writeJson(f, v) { await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, JSON.stringify(v, null, 2)); }

export class Settings {
  constructor(dir) { this.file = path.join(dir, 'settings.json'); this.v = { experimentalWrites: false, lastAddress: '', ...SAFETY_DEFAULTS }; }
  async load() { this.v = { ...this.v, ...(await readJson(this.file, {})) }; this.v.experimentalWrites = this.v.experimentalWrites === true; return this; }
  get() { return this.v; }
  async set(patch) { this.v = { ...this.v, ...patch }; await writeJson(this.file, this.v); return this.v; }
}

export class Presets {
  constructor(dir) { this.file = path.join(dir, 'presets.json'); }
  list() { return readJson(this.file, []); }
  async save(name, change) {
    name = String(name || '').trim(); if (!name) throw new Error('Preset needs a name');
    const { errors } = validateChange(change); if (errors.length) throw new Error(errors.join('; '));
    const all = (await this.list()).filter((p) => p.name !== name); all.push({ name, change }); await writeJson(this.file, all); return all;
  }
  async remove(name) { const all = (await this.list()).filter((p) => p.name !== name); await writeJson(this.file, all); return all; }
}

export async function buildDiagnostics({ dir, snapshot, versions, lastError }) {
  let log = ''; try { log = (await fs.readFile(path.join(dir, 'audit.log'), 'utf8')).split('\n').slice(-200).join('\n'); } catch {}
  return { generatedAt: new Date().toISOString(), versions, lastError: lastError || null, snapshot: snapshot || null, auditLogTail: log,
    note: 'Contains device address and settings read from the wall. No credentials are collected.' };
}
