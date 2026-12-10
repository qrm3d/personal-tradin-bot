const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', Object.fromEntries(
  ['info', 'discover', 'open', 'refresh', 'close', 'plan', 'apply', 'backups', 'revert', 'setExperimental', 'presets', 'presetSave', 'presetRemove', 'diagnostics', 'pending', 'keep', 'safetyGet', 'safetySet', 'plan:new', 'plan:catalog', 'plan:analyze', 'plan:open', 'plan:save', 'plan:csv', 'plan:compare', 'hwcheck', 'hwcheckSave'].map((c) => [c, inv(c)])));
contextBridge.exposeInMainWorld('events', { onAutoReverted: (cb) => ipcRenderer.on('auto-reverted', (_e, r) => cb(r)) });
