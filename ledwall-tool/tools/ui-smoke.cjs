// Run: node tools/ui-smoke.cjs  (needs playwright; preinstalled in the Claude cloud env)
const { chromium } = require('playwright');
const path = require('node:path');
(async () => {
  const { MockDriver } = await import('../src/core/mock-driver.mjs');
  const { DeviceService } = await import('../src/core/service.mjs');
  const svc = new DeviceService(new MockDriver());
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 1 });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const wrap = async (f) => { try { return { ok: true, data: await f() }; } catch (e) { return { ok: false, error: e.message }; } };
  await p.exposeFunction('__discover', () => wrap(() => svc.discover()));
  await p.exposeFunction('__open', (a) => wrap(() => svc.open(a)));
  await p.exposeFunction('__refresh', () => wrap(() => svc.refresh()));
  await p.addInitScript(() => { window.api = { discover: () => __discover(), open: (a) => __open(a), refresh: () => __refresh(), close: async () => ({ ok: true }), info: async () => ({ mock: true }) }; });
  await p.goto('file://' + path.resolve(__dirname, '../app/index.html'));
  await p.click('#refresh', { force: true }).catch(() => {}); // hidden before connect; ignore
  await p.click('#scan'); await p.waitForSelector('#found button');
  await p.click('#found button'); await p.waitForSelector('#status:not([hidden])');
  const text = await p.textContent('#kv');
  await p.click('#refresh');
  await p.screenshot({ path: path.resolve(__dirname, '../docs/ui-mock.png') });
  const ok = /Brightness72/.test(text) && /MOCK DATA/.test(await p.textContent('#mode')) && !errors.length;
  console.log(ok ? 'UI smoke PASS' : 'UI smoke FAIL', { text, errors });
  await b.close(); process.exit(ok ? 0 : 1);
})();
