const $ = (id) => document.getElementById(id);
const msg = (t, err) => { $('msg').textContent = t; $('msg').className = err ? 'err' : ''; };
const val = (v) => (v && typeof v === 'object' && 'error' in v) ? `unavailable (${v.error})` : (v ?? 'n/a');

function render(s) {
  $('status').hidden = false;
  const rows = [['Address', s.address], ['Brightness', val(s.brightness)], ['Gamma', val(s.gamma)],
    ['Display mode', val(s.displayMode)], ['Devices', s.devices.map((d) => d.model || `#${d.index}`).join(', ') || 'none']];
  $('kv').replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = String(v); return [dt, dd];
  }));
  const head = '<tr><th>#</th><th>Width</th><th>Height</th></tr>';
  $('screens').innerHTML = head;
  for (const sc of s.screens) {
    const tr = document.createElement('tr');
    for (const x of [sc.index, sc.width ?? '?', sc.height ?? '?']) { const td = document.createElement('td'); td.textContent = x; tr.append(td); }
    $('screens').append(tr);
  }
}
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
