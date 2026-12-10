import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DeviceService } from '../src/core/service.mjs';
import { MockDriver } from '../src/core/mock-driver.mjs';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';
import { WriteService } from '../src/core/write-service.mjs';
import { Settings, Presets, buildDiagnostics } from '../src/core/stores.mjs';
import { runHwCheck } from '../src/hwcheck.mjs';
import { starterProject, catalogInfo, runPlan, planCsv, planVsLive, parseLedwall, serializeLedwall } from '../src/planner/service.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const useMock = process.argv.includes('--mock') || process.env.LEDWALL_MOCK === '1';
const driver = useMock ? new MockDriver({ writable: true }) : new NovaStarWriteDriver();
const service = new DeviceService(driver);
let win, settings, presets, writes, lastError = null, lastSnapshot = null;

const wrap = (fn) => async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; }
  catch (e) { lastError = String(e.message || e); return { ok: false, error: lastError }; }
};
const confirm = async (title, detail) => (await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Apply to wall'], defaultId: 0, cancelId: 0, title, message: title, detail })).response === 1;
const fmt = (diff) => diff.map((d) => `${d.field}: ${d.from ?? '?'} -> ${d.to}`).join('\n');

app.whenReady().then(async () => {
  const userDir = app.getPath('userData');
  settings = await new Settings(userDir).load(); presets = new Presets(userDir);
  writes = new WriteService({ driver, dir: userDir, getSettings: () => settings.get(), onAutoRevert: (r) => win?.webContents.send('auto-reverted', r) });

  ipcMain.handle('info', () => ({ mock: useMock, experimentalWrites: settings.get().experimentalWrites, lastAddress: settings.get().lastAddress }));
  ipcMain.handle('discover', wrap(() => service.discover()));
  ipcMain.handle('open', wrap(async (addr) => { lastSnapshot = await service.open(addr); await settings.set({ lastAddress: addr }); return lastSnapshot; }));
  ipcMain.handle('refresh', wrap(async () => (lastSnapshot = await service.refresh())));
  ipcMain.handle('close', wrap(() => service.close()));
  // Writes: confirmation happens HERE, in the main process, never trusted from the page.
  ipcMain.handle('plan', wrap((change) => writes.plan(change)));
  ipcMain.handle('apply', wrap(async (change) => {
    const p = await writes.plan(change);
    if (!p.ok) throw new Error(p.errors.join('; '));
    if (!settings.get().experimentalWrites) throw new Error('Writes are disabled. Enable experimental writes in Settings first.');
    if (!(await confirm('Apply these changes to the LED wall?', `${fmt(p.diff)}\n\n${p.warnings.join('\n')}\n\nA backup is saved first.`))) return { cancelled: true };
    return writes.apply(change, { confirmed: true });
  }));
  ipcMain.handle('pending', () => ({ ok: true, data: writes.pending() }));
  ipcMain.handle('keep', wrap(() => writes.keep()));
  ipcMain.handle('safetyGet', wrap(() => { const { brightnessCeiling, maxRaise, keepSeconds } = settings.get(); return { brightnessCeiling, maxRaise, keepSeconds }; }));
  ipcMain.handle('safetySet', wrap(async (v) => {
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, Number(x)));
    const n = { brightnessCeiling: clamp(v.brightnessCeiling, 1, 100), maxRaise: clamp(v.maxRaise, 5, 50), keepSeconds: clamp(v.keepSeconds, 0, 120) };
    if (Object.values(n).some(Number.isNaN)) throw new Error('Invalid safety values');
    await settings.set(n); return n;
  }));
  ipcMain.handle('backups', wrap(() => writes.listBackups()));
  ipcMain.handle('revert', wrap(async (id) => {
    if (!settings.get().experimentalWrites) throw new Error('Writes are disabled.');
    if (!(await confirm('Restore previous values?', `Restores backup ${id}.`))) return { cancelled: true };
    return writes.revert(id);
  }));
  ipcMain.handle('setExperimental', wrap(async (on, phrase) => {
    if (on) {
      if (phrase !== 'ENABLE WRITES') throw new Error('Type ENABLE WRITES exactly to turn this on.');
      if (!(await confirm('Enable experimental writes?', 'This build has not been verified on VX Pro hardware. Test on a spare panel first.'))) return settings.get();
    }
    return settings.set({ experimentalWrites: !!on });
  }));
  ipcMain.handle('presets', wrap(() => presets.list()));
  ipcMain.handle('presetSave', wrap((name, change) => presets.save(name, change)));
  ipcMain.handle('presetRemove', wrap((name) => presets.remove(name)));
  ipcMain.handle('diagnostics', wrap(async () => {
    const versions = { app: app.getVersion(), electron: process.versions.electron, node: process.versions.node, platform: process.platform, mock: useMock };
    const d = await buildDiagnostics({ dir: app.getPath('userData'), snapshot: lastSnapshot, versions, lastError });
    const r = await dialog.showSaveDialog(win, { defaultPath: 'ledwall-diagnostics.json' });
    if (r.canceled || !r.filePath) return { cancelled: true };
    await fs.writeFile(r.filePath, JSON.stringify(d, null, 2)); return { path: r.filePath };
  }));

  // ---- in-app hardware check (no Node/npm needed on the warehouse laptop) ----
  let lastReport = null;
  ipcMain.handle('hwcheck', wrap(async (address, allowWrites, phrase) => {
    address = String(address || '').trim(); if (!address) throw new Error('Enter the processor IP address first.');
    if (allowWrites) {
      if (phrase !== 'I AM ON SITE') throw new Error('Type I AM ON SITE exactly to include write tests.');
      if (!(await confirm('Run write tests on the wall?', 'Brightness is lowered by 3 points for a moment and restored exactly. Brightness is never raised. Watch the wall.'))) return { cancelled: true };
    }
    await service.close().catch(() => {});      // the check opens its own session; avoid two sessions to one device
    const logs = []; const hdriver = useMock ? new MockDriver({ writable: true }) : new NovaStarWriteDriver();
    lastReport = await runHwCheck({ driver: hdriver, address, allowWrites, dir: path.join(app.getPath('userData'), 'hwcheck'), log: (l) => logs.push(l) });
    lastSnapshot = null; return { report: lastReport, logs };
  }));
  ipcMain.handle('hwcheckSave', wrap(async () => {
    if (!lastReport) throw new Error('Run the check first.');
    const r = await dialog.showSaveDialog(win, { defaultPath: 'hwcheck-report.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { cancelled: true };
    await fs.writeFile(r.filePath, JSON.stringify(lastReport, null, 2)); return { path: r.filePath };
  }));

  // ---- planner: pure functions; files only via user-chosen dialog paths ----
  ipcMain.handle('plan:new', wrap(() => starterProject()));
  ipcMain.handle('plan:catalog', wrap(() => catalogInfo()));
  ipcMain.handle('plan:analyze', wrap((project) => runPlan(project)));
  ipcMain.handle('plan:open', wrap(async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'LED Wall plan', extensions: ['ledwall', 'json'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return { cancelled: true };
    const parsed = parseLedwall(await fs.readFile(r.filePaths[0], 'utf8')); return { ...parsed, path: r.filePaths[0] };
  }));
  ipcMain.handle('plan:save', wrap(async (project) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: `${(project.name || 'plan').replace(/[^\w .-]/g, '_')}.ledwall`, filters: [{ name: 'LED Wall plan', extensions: ['ledwall'] }] });
    if (r.canceled || !r.filePath) return { cancelled: true };
    await fs.writeFile(r.filePath, serializeLedwall(project)); return { path: r.filePath };
  }));
  ipcMain.handle('plan:csv', wrap(async (project, kind) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: kind === 'power' ? 'power-circuits.csv' : 'data-cables.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return { cancelled: true };
    await fs.writeFile(r.filePath, planCsv(project, kind)); return { path: r.filePath };
  }));
  ipcMain.handle('plan:compare', wrap(async (project, wallId) => planVsLive(project, wallId, await service.refresh())));

  win = new BrowserWindow({ width: 1100, height: 780, title: 'LED Wall Tool',
    webPreferences: { preload: path.join(dir, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.loadFile(path.join(dir, 'index.html'));
});
app.on('window-all-closed', () => { service.close().catch(() => {}); app.quit(); });
