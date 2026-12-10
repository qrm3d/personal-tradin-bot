const $ = (id) => document.getElementById(id);
const msg = (t, err) => { $('msg').textContent = t; $('msg').className = err ? 'err' : ''; };
const val = (v) => (v && typeof v === 'object' && 'error' in v) ? `unavailable (${v.error})` : (v ?? 'n/a');

let render = function (s) {
  $('status').hidden = false;
  const rows = [['Address', s.address], ['Brightness', val(s.brightness)], ['Gamma', val(s.gamma)],
    ['Display mode', val(s.displayMode)], ['Devices', s.devices.map((d) => d.model || `#${d.index}`).join(', ') || 'none']];
  $('kv').replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = String(v); return [dt, dd];
  }));
  const head = '<tr><th>#</th><th>Cabinets (cols x rows)</th><th>Pixels per cabinet</th></tr>';
  $('screens').innerHTML = head;
  for (const sc of s.screens) {
    const tr = document.createElement('tr');
    for (const x of [sc.index, `${sc.ScanBdCols ?? '?'} x ${sc.ScanBdRows ?? '?'}`, `${sc.PixelColsInScanBd ?? '?'} x ${sc.PixelRowsInScanBd ?? '?'}`]) { const td = document.createElement('td'); td.textContent = x; tr.append(td); }
    $('screens').append(tr);
  }
};
async function call(p) { const r = await p; if (!r.ok) { msg(r.error, true); return null; } return r.data; }
async function connect(addr) {
  msg(`Connecting to ${addr}…`);
  const s = await call(window.api.open(addr)); if (s) { msg('Connected (read-only).'); render(s); }
}
$('scan').onclick = async () => {
  msg('Scanning…'); const list = await call(window.api.discover()); if (!list) return;
  msg(list.length ? `Found ${list.length}` : 'No devices found. Check subnet/firewall, or enter an IP.');
  $('found').replaceChildren(...list.map((a) => { const li = document.createElement('li'); const b = document.createElement('button'); b.textContent = a; b.onclick = () => connect(a); li.append(b); return li; }));
};
$('connect').onclick = () => { const a = $('manual').value.trim(); if (a) connect(a); };
$('refresh').onclick = async () => { const s = await call(window.api.refresh()); if (s) render(s); };
window.api.info().then((i) => { $('mode').textContent = i.mock ? 'MOCK DATA' : 'LIVE'; });

// ---- controls, presets, backups, safety ----
let writesOn = false, planned = null;
const num = (id) => { const v = $(id).value; return v === '' ? undefined : Number(v); };
function readChange() {
  const c = {}; const b = num('bri'), g = num('gam'), p = num('pat');
  if (b !== undefined) c.brightness = b; if (g !== undefined) c.gamma = g; if (p !== undefined) c.displayMode = p; return c;
}
function setGate(on) {
  writesOn = on; $('exp').checked = on;
  $('gate').textContent = on ? 'Experimental writes ENABLED. Preview, then confirm in the dialog.' : 'Writes are OFF. You can preview changes but not apply them. Turn them on under Safety & support.';
  $('gate').className = on ? 'warn' : 'note'; $('apply').disabled = !(on && planned);
  $('wmode').textContent = on ? 'WRITES ON' : 'WRITES OFF'; $('wmode').className = on ? 'badge warnb' : 'badge ro';
}
const old = render;
render = function (s) { // show controls and prefill from current values
  old(s); $('controls').hidden = false;
  if (typeof s.brightness === 'number') $('bri').value = s.brightness; if (typeof s.gamma === 'number') $('gam').value = s.gamma;
  loadPresets(); loadBackups();
};
$('preview').onclick = async () => {
  const change = readChange(); planned = null; $('apply').disabled = true;
  const p = await call(window.api.plan(change)); if (!p) return;
  const lines = p.diff.map((d) => `${d.field}: ${d.from ?? '?'} -> ${d.to}`);
  $('plan').textContent = (p.ok ? lines.join('\n') : '') + (p.errors.length ? '\nERROR: ' + p.errors.join('; ') : '') + (p.warnings.length ? '\nWARNING: ' + p.warnings.join(' ') : '');
  if (p.ok) { planned = change; $('apply').disabled = !writesOn; }
};
$('apply').onclick = async () => {
  if (!planned) return; const r = await call(window.api.apply(planned)); if (!r) return;
  if (r.cancelled) { msg('Cancelled. Nothing was sent.'); return; }
  msg(`${r.note} Backup ${r.backup}.`, !r.verified); planned = null; $('apply').disabled = true;
  const s = await call(window.api.refresh()); if (s) render(s);
};
async function loadPresets() {
  const l = await call(window.api.presets()) || [];
  $('presets').replaceChildren(...l.map((p) => { const li = document.createElement('li'); li.className = 'p';
    const use = document.createElement('button'); use.textContent = `${p.name} (${Object.entries(p.change).map(([k, v]) => k + '=' + v).join(', ')})`;
    use.onclick = () => { $('bri').value = p.change.brightness ?? ''; $('gam').value = p.change.gamma ?? ''; $('pat').value = p.change.displayMode ?? ''; $('preview').click(); };
    const del = document.createElement('button'); del.textContent = 'Delete'; del.onclick = async () => { await call(window.api.presetRemove(p.name)); loadPresets(); };
    li.append(use, del); return li; }));
}
$('psave').onclick = async () => { const c = readChange(); delete c.displayMode; if (await call(window.api.presetSave($('pname').value, c))) { msg('Preset saved.'); loadPresets(); } };
async function loadBackups() {
  const l = await call(window.api.backups()) || [];
  $('backups').replaceChildren(...l.map((id) => { const o = document.createElement('option'); o.value = id; o.textContent = id; return o; }));
}
$('revert').onclick = async () => { const id = $('backups').value; if (!id) return msg('No backup selected.', true);
  const r = await call(window.api.revert(id)); if (r && !r.cancelled) { msg('Restored.'); const s = await call(window.api.refresh()); if (s) render(s); } };
$('exp').onchange = async () => {
  const on = $('exp').checked; const r = await call(window.api.setExperimental(on, $('phrase').value));
  const info = await window.api.info(); setGate(info.experimentalWrites); if (r) msg(info.experimentalWrites ? 'Writes enabled.' : 'Writes disabled.');
};
$('diag').onclick = async () => { const r = await call(window.api.diagnostics()); if (r && r.path) msg('Saved ' + r.path); };
window.api.info().then((i) => setGate(i.experimentalWrites));

// ---- keep-or-revert banner, safety settings, config notice ----
let keepTimer = null, lastBackup = null;
async function pollPending() {
  const r = await window.api.pending(); const p = r.ok ? r.data : null;
  if (!p) { $('keepbar').hidden = true; clearInterval(keepTimer); keepTimer = null; return; }
  lastBackup = p.backup; $('keepbar').hidden = false;
  $('keeptext').textContent = `Keep these changes? Reverting automatically in ${Math.max(0, Math.ceil((p.expiresAt - Date.now()) / 1000))}s`;
}
function watchPending() { pollPending(); if (!keepTimer) keepTimer = setInterval(pollPending, 500); }
$('keepbtn').onclick = async () => { await call(window.api.keep()); pollPending(); msg('Changes kept.'); };
$('revertnow').onclick = async () => { if (lastBackup) { await call(window.api.revert(lastBackup)); pollPending(); const s = await call(window.api.refresh()); if (s) render(s); } };
window.events?.onAutoReverted(async (r) => { pollPending(); msg(r.ok ? 'No confirmation: reverted automatically.' : 'AUTO-REVERT FAILED: ' + r.error, !r.ok); const s = await call(window.api.refresh()); if (s) render(s); });
const origApply = $('apply').onclick;
$('apply').onclick = async () => { await origApply(); watchPending(); };
async function loadSafety() { const s = await call(window.api.safetyGet()); if (!s) return; $('sCeil').value = s.brightnessCeiling; $('sRaise').value = s.maxRaise; $('sKeep').value = s.keepSeconds; }
$('sSave').onclick = async () => { const v = await call(window.api.safetySet({ brightnessCeiling: $('sCeil').value, maxRaise: $('sRaise').value, keepSeconds: $('sKeep').value })); if (v) { msg('Safety settings saved.'); loadSafety(); } };
loadSafety();
const render2 = render;
render = function (s) { render2(s); if (s.configError) { msg(`Connected, but this device has no valid screen layout (${s.configError}). Controls need a configured screen.`, true); } };

// ---- in-app hardware check ----
$('hcRun').onclick = async () => {
  const out = $('hcOut'); out.replaceChildren(); $('hcSave').hidden = true; msg('Running hardware check…');
  const r = await call(window.api.hwcheck($('hcIp').value || $('manual').value, $('hcW').checked, $('hcPhrase').value));
  if (!r) return; if (r.cancelled) { msg('Cancelled. Nothing was written.'); return; }
  for (const c of r.report.checks) { const d = document.createElement('div'); d.className = 'iss ' + ({ PASS: 'ok', FAIL: 'error', WARN: 'warning', SKIP: 'info' }[c.status]); d.textContent = `${c.status}  ${c.name}${c.detail ? ': ' + c.detail : ''}`; out.append(d); }
  const s = r.report.summary; const f = document.createElement('p'); f.className = s.fail ? 'err' : 'note';
  f.textContent = `${s.pass} passed, ${s.fail} failed, ${s.warn} warnings, ${s.skip} skipped.` + (r.report.restored === null ? '' : ` Baseline restored: ${r.report.restored ? 'yes' : 'NO - check the wall'}.`); out.append(f);
  $('hcSave').hidden = false; msg(s.fail ? 'Hardware check finished with failures.' : 'Hardware check finished.', !!s.fail);
};
$('hcSave').onclick = async () => { const r = await call(window.api.hwcheckSave()); if (r && r.path) msg('Saved ' + r.path); };
