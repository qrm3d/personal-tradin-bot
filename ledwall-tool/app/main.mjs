import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DeviceService } from '../src/core/service.mjs';
import { MockDriver } from '../src/core/mock-driver.mjs';
import { NovaStarReadOnlyDriver } from '../src/core/novastar-driver.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const useMock = process.argv.includes('--mock') || process.env.LEDWALL_MOCK === '1';
const service = new DeviceService(useMock ? new MockDriver() : new NovaStarReadOnlyDriver());

// Only read operations are exposed to the renderer. No write channel exists.
const wrap = (fn) => async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: String(e.message || e) }; }
};
ipcMain.handle('discover', wrap(() => service.discover()));
ipcMain.handle('open', wrap((addr) => service.open(addr)));
ipcMain.handle('refresh', wrap(() => service.refresh()));
ipcMain.handle('close', wrap(() => service.close()));
ipcMain.handle('info', () => ({ mock: useMock }));

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1000, height: 700, title: 'LED Wall Tool',
    webPreferences: { preload: path.join(dir, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(dir, 'index.html'));
});
app.on('window-all-closed', () => { service.close().catch(() => {}); app.quit(); });
