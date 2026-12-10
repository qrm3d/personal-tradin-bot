// Run: NODE_PATH=$(npm root -g) node tools/ui-smoke.cjs   (needs playwright)
// Exercises the real renderer with the real core services over a mock driver. Native dialogs are auto-accepted in the stub.
const { chromium } = require('playwright');
const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
(async () => {
  const { MockDriver } = await import('../src/core/mock-driver.mjs');
  const { DeviceService } = await import('../src/core/service.mjs');
  const { WriteService } = await import('../src/core/write-service.mjs');
  const { Settings, Presets } = await import('../src/core/stores.mjs');
  const plan = await import('../src/planner/service.mjs');
  const { runHwCheck } = await import('../src/hwcheck.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lwt-ui-'));
  const driver = new MockDriver({ writable: true }); const svc = new DeviceService(driver);
  const settings = await new Settings(dir).load(); const presets = new Presets(dir);
  const writes = new WriteService({ driver, dir, getSettings: () => settings.get() });
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const wrap = async (f) => { try { return { ok: true, data: await f() }; } catch (e) { return { ok: false, error: e.message }; } };
  const exp = {
    __info: async () => ({ mock: true, experimentalWrites: settings.get().experimentalWrites }),
    __discover: () => wrap(() => svc.discover()), __open: (a) => wrap(() => svc.open(a)), __refresh: () => wrap(() => svc.refresh()),
    __plan: (c) => wrap(() => writes.plan(c)), __apply: (c) => wrap(() => writes.apply(c, { confirmed: true })),
    __backups: () => wrap(() => writes.listBackups()), __revert: (id) => wrap(() => writes.revert(id)),
    __setExp: (on, ph) => wrap(async () => { if (on && ph !== 'ENABLE WRITES') throw new Error('Type ENABLE WRITES exactly to turn this on.'); return settings.set({ experimentalWrites: !!on }); }),
    __pending: async () => ({ ok: true, data: writes.pending() }), __keep: () => wrap(() => writes.keep()), __sget: () => wrap(async () => { const { brightnessCeiling, maxRaise, keepSeconds } = { ...{ brightnessCeiling: 100, maxRaise: 25, keepSeconds: 20 }, ...settings.get() }; return { brightnessCeiling, maxRaise, keepSeconds }; }), __sset: (v) => wrap(() => settings.set({ brightnessCeiling: +v.brightnessCeiling, maxRaise: +v.maxRaise, keepSeconds: +v.keepSeconds })),
    __pnew: () => wrap(() => plan.starterProject()), __pcat: () => wrap(() => plan.catalogInfo()), __pan: (p) => wrap(() => plan.runPlan(p)),
    __pcmp: (p, id) => wrap(async () => plan.planVsLive(p, id, await svc.refresh())), __pnop: async () => ({ ok: true, data: { cancelled: true } }),
    __hc: (ip, w, ph) => wrap(async () => { if (w && ph !== 'I AM ON SITE') throw new Error('Type I AM ON SITE exactly to include write tests.'); const logs = []; const rep = await runHwCheck({ driver: new MockDriver({ writable: true }), address: ip, allowWrites: w, dir, log: (l) => logs.push(l), sleep: async () => {} }); return { report: rep, logs }; }),
    __presets: () => wrap(() => presets.list()), __pSave: (n, c) => wrap(() => presets.save(n, c)), __pRm: (n) => wrap(() => presets.remove(n)),
  };
  for (const [k, f] of Object.entries(exp)) await p.exposeFunction(k, f);
  await p.addInitScript(() => { window.api = { info: __info, discover: __discover, open: __open, refresh: __refresh, close: async () => ({ ok: true }), plan: __plan, apply: __apply, backups: __backups, revert: __revert, setExperimental: __setExp, presets: __presets, presetSave: __pSave, presetRemove: __pRm, hwcheck: __hc, hwcheckSave: __pnop, 'plan:new': __pnew, 'plan:catalog': __pcat, 'plan:analyze': __pan, 'plan:compare': __pcmp, 'plan:open': __pnop, 'plan:save': __pnop, 'plan:csv': __pnop, pending: __pending, keep: __keep, safetyGet: __sget, safetySet: __sset, diagnostics: async () => ({ ok: true, data: { cancelled: true } }) }; });
  await p.goto('file://' + path.resolve(__dirname, '../app/index.html'));
  const checks = {};
  await p.click('#scan'); await p.waitForSelector('#found button'); await p.click('#found button'); await p.waitForSelector('#controls:not([hidden])');
  checks.prefill = (await p.inputValue('#bri')) === '72.16';
  await p.fill('#bri', '40'); await p.click('#preview'); await p.waitForFunction(() => /brightness: 72\.16 -> 40/.test(document.getElementById('plan').textContent));
  checks.applyLockedWhenOff = await p.isDisabled('#apply');
  await p.check('#exp'); await p.waitForTimeout(150);
  checks.stillOffWithoutPhrase = !(await p.isChecked('#exp')) || /ENABLE WRITES/.test(await p.textContent('#msg'));
  await p.fill('#phrase', 'ENABLE WRITES'); await p.check('#exp'); await p.waitForFunction(() => /ENABLED/.test(document.getElementById('gate').textContent));
  await p.click('#preview'); await p.waitForTimeout(150);
  checks.applyEnabled = !(await p.isDisabled('#apply'));
  await p.fill('#sKeep', '30'); await p.click('#sSave'); await p.waitForFunction(() => /Safety settings saved/.test(document.getElementById('msg').textContent));
  await p.click('#apply'); await p.waitForFunction(() => /Read back matches/.test(document.getElementById('msg').textContent));
  checks.applied = Math.abs(driver.state.brightness - 40) < 0.5;
  await p.waitForSelector('#keepbar:not([hidden])'); checks.keepBannerShown = /Reverting automatically in/.test(await p.textContent('#keeptext'));
  await p.click('#keepbtn'); await p.waitForSelector('#keepbar', { state: 'hidden' }); checks.keepHidesBanner = true;
  await p.fill('#pname', 'Dim'); await p.click('#psave'); await p.waitForSelector('#presets li');
  checks.preset = (await p.textContent('#presets')).includes('Dim');
  await p.click('#revert'); await p.waitForFunction(() => /Restored/.test(document.getElementById('msg').textContent));
  checks.reverted = driver.state.brightness === 72.16;
  await p.screenshot({ path: path.resolve(__dirname, '../docs/ui-mock.png'), fullPage: true });
  // ---- in-app hardware check ----
  await p.fill('#hcIp', 'mock://x'); await p.click('#hcRun'); await p.waitForSelector('#hcOut .iss');
  checks.hcReadOnly = /write tests/.test(await p.textContent('#hcOut')) && !/FAIL/.test(await p.textContent('#hcOut')) && driver.state.brightness !== undefined;
  await p.check('#hcW'); await p.click('#hcRun'); await p.waitForFunction(() => /type i am on site/i.test(document.getElementById('msg').textContent));
  checks.hcPhraseRequired = true;
  await p.fill('#hcPhrase', 'I AM ON SITE'); await p.click('#hcRun'); await p.waitForFunction(() => /2b byte-exact/.test(document.getElementById('hcOut').textContent));
  checks.hcWrites = /Baseline restored: yes/.test(await p.textContent('#hcOut')) && !/FAIL/.test(await p.textContent('#hcOut'));
  // ---- Plan tab ----
  await p.click('#tab-plan'); await p.waitForSelector('#results .iss');
  checks.planStartsWithErrors = /Panel pixel size is missing/.test(await p.textContent('#results'));
  const inputs = async (label) => p.locator('#plan-root label', { hasText: label });
  await p.locator('#plan-root label:has-text("px W") input').first().fill('168'); await p.locator('#plan-root label:has-text("px H") input').first().fill('168');
  await p.locator('#plan-root label:has-text("Max W") input').first().fill('135'); await p.locator('#plan-root label:has-text("Avg W") input').first().fill('45');
  await p.locator('#plan-root label:has-text("Columns") input').first().fill('10'); await p.locator('#plan-root label:has-text("Rows") input').first().fill('6');
  await p.locator('#plan-root label:has-text("Processor") select').nth(1).selectOption({ label: 'NovaStar VX400 Pro' }).catch(() => {});
  await p.waitForFunction(() => /No errors|error\(s\)/.test(document.getElementById('results').textContent) && /Port\s*Panels/.test(document.getElementById('results').textContent));
  const resText = await p.textContent('#results');
  checks.planNoErrors = /No errors/.test(resText);
  checks.planPorts = /3 of \d+ ports used/.test(resText) && /86\.8/.test(resText);
  checks.planMapShown = (await p.locator('#results svg rect').count()) >= 60;
  checks.planUnverifiedShown = /Unverified catalog figures/.test(resText);
  await p.click('button:has-text("Compare to live wall")'); await p.waitForSelector('#compare .iss');
  checks.planCompare = /columns|rows|pixels per cabinet|ports used/.test(await p.textContent('#compare')) && !/undefined/.test(await p.textContent('#compare'));
  await p.screenshot({ path: path.resolve(__dirname, '../docs/ui-plan.png'), fullPage: true });
  const ok = Object.values(checks).every(Boolean) && !errors.length;
  console.log(ok ? 'UI smoke PASS' : 'UI smoke FAIL', checks, errors);
  await b.close(); process.exit(ok ? 0 : 1);
})();
