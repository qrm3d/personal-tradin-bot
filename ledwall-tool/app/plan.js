// Plan tab. All calculation happens in the main process (src/planner); this file is forms + display only.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e[k] = v; } for (const k of kids) if (k != null) e.append(k); return e; };
  let project = null, catalog = null, result = null, selectedWall = null, timer = null;
  const pmsg = (t, err) => { $('p-msg').textContent = t; $('p-msg').className = err ? 'err' : 'note'; };
  const call = async (p) => { const r = await p; if (!r.ok) { pmsg(r.error, true); return null; } return r.data; };

  // ---- tabs ----
  const show = (plan) => { $('view-plan').hidden = !plan; $('view-control').hidden = plan; $('tab-plan').classList.toggle('on', plan); $('tab-control').classList.toggle('on', !plan); if (plan && !project) init(); };
  $('tab-plan').onclick = () => show(true); $('tab-control').onclick = () => show(false);

  async function init() { catalog = await call(window.api['plan:catalog']()); project = await call(window.api['plan:new']()); selectedWall = project.walls[0]?.id; draw(); }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(analyze, 120); };
  async function analyze() { result = await call(window.api['plan:analyze'](project)); if (result) drawResults(); }

  // ---- generic field helpers ----
  function num(obj, key, label, { step = 1, min, cls = '' } = {}) {
    const i = el('input', { type: 'number', step, value: obj[key] ?? '', class: cls }); if (min !== undefined) i.min = min;
    i.oninput = () => { obj[key] = i.value === '' ? 0 : Number(i.value); schedule(); }; return el('label', { text: label }, i);
  }
  function txt(obj, key, label) { const i = el('input', { type: 'text', value: obj[key] ?? '', class: 'wide' }); i.oninput = () => { obj[key] = i.value; schedule(); }; return el('label', { text: label }, i); }
  function sel(get, set, label, options, cls = '') {
    const s = el('select', { class: cls }); for (const [v, t] of options) s.append(el('option', { value: v, text: t }));
    s.value = get() ?? ''; s.onchange = () => { set(s.value === '' ? null : s.value); schedule(); }; return el('label', { text: label }, s);
  }
  const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

  function draw() {
    const root = $('plan-root'); root.replaceChildren();
    const sPanel = el('section', { class: 'panel full' }, el('h2', { text: 'Project settings' }));
    const st = project.settings;
    sPanel.append(el('div', { class: 'frow' }, txt(project, 'name', 'Plan name'),
      num(st, 'frameRate', 'Frame rate (Hz)'),
      sel(() => String(st.bitDepth), (v) => { st.bitDepth = Number(v); }, 'Bit depth', [['8', '8-bit'], ['10', '10-bit'], ['12', '12-bit']]),
      sel(() => String(st.voltage), (v) => { st.voltage = v; }, 'Voltage', [['120', '120 V'], ['208', '208 V'], ['230', '230 V'], ['240', '240 V']]),
      num(st, 'breakerAmps', 'Breaker (A)'), num(st, 'derate', 'Load limit (0.8 = 80%)', { step: 0.05 })));
    root.append(sPanel);

    const pnl = el('section', { class: 'panel' }, el('h2', { text: 'Panel types' }));
    project.panelTypes.forEach((t) => {
      const s = t.spec;
      pnl.append(el('div', { class: 'frow' }, txt(s, 'name', 'Name'), num(s, 'pxW', 'px W'), num(s, 'pxH', 'px H'), num(s, 'wMax', 'Max W'), num(s, 'wAvg', 'Avg W'), num(s, 'maxPerPort', 'Max/port (0=none)'),
        el('button', { class: 'small', text: 'Remove', onclick: () => { if (project.walls.some((w) => w.panelTypeID === t.id)) return pmsg('Panel type is used by a wall', true); project.panelTypes = project.panelTypes.filter((x) => x !== t); draw(); schedule(); } })));
    });
    pnl.append(el('button', { class: 'small', text: 'Add panel type', onclick: () => { project.panelTypes.push({ id: uid('panel'), spec: { mfr: '', name: 'New panel', pxW: 0, pxH: 0, mmW: 500, mmH: 500, mmD: 80, kg: 0, wMax: 0, wAvg: 0, maxPerPort: 0, maxPerPowerLink: 0, verified: false } }); draw(); schedule(); } }),
      el('p', { class: 'unv', text: 'Panel numbers must come from the manufacturer spec sheet. Nothing is pre-filled on purpose.' }));
    root.append(pnl);

    const prc = el('section', { class: 'panel' }, el('h2', { text: 'Processors' }));
    project.processors.forEach((p) => {
      const known = catalog.processors.some((c) => c.model === p.model);
      prc.append(el('div', { class: 'frow' }, txt(p, 'name', 'Name'),
        sel(() => p.model, (v) => { p.model = v; }, 'Model', [...catalog.processors.map((c) => [c.model, c.name]), ...(known ? [] : [[p.model, `${p.model} (not in catalog)`]])], 'wide'),
        num(p, 'inputW', 'Input W'), num(p, 'inputH', 'Input H'),
        el('button', { class: 'small', text: 'Remove', onclick: () => { if (project.walls.some((w) => w.processorID === p.id)) return pmsg('Processor is used by a wall', true); project.processors = project.processors.filter((x) => x !== p); draw(); schedule(); } })));
    });
    prc.append(el('button', { class: 'small', text: 'Add processor', onclick: () => { project.processors.push({ id: uid('proc'), name: 'VX600 Pro', number: String(project.processors.length + 1), model: 'novaVX600Pro', inputW: 1920, inputH: 1080, portPixelsOverride: 0, sourceID: null, sourceOutput: 0 }); draw(); schedule(); } }));
    root.append(prc);

    const wl = el('section', { class: 'panel full' }, el('h2', { text: 'Walls' }));
    const presets = Object.entries(catalog.presets);
    project.walls.forEach((w) => {
      wl.append(el('div', { class: 'frow' }, txt(w, 'name', 'Name'), num(w, 'cols', 'Columns', { min: 1 }), num(w, 'rows', 'Rows', { min: 1 }),
        sel(() => w.panelTypeID, (v) => { w.panelTypeID = v; }, 'Panel', [['', '(none)'], ...project.panelTypes.map((t) => [t.id, t.spec.name])], 'wide'),
        sel(() => w.processorID, (v) => { w.processorID = v; }, 'Processor', [['', '(none)'], ...project.processors.map((p) => [p.id, p.name])], 'wide'),
        sel(() => w.data.pattern.preset, (v) => { w.data.pattern.preset = v; }, 'Data pattern', presets, 'wide'),
        sel(() => w.data.pattern.start, (v) => { w.data.pattern.start = v; }, 'Start', [['auto', 'Auto'], ['bottomLeft', 'Bottom left'], ['bottomRight', 'Bottom right'], ['topLeft', 'Top left'], ['topRight', 'Top right']]),
        sel(() => w.data.pattern.chunk, (v) => { w.data.pattern.chunk = v; }, 'Chunking', [['lines', 'Whole lines'], ['fill', 'Fill'], ['balanced', 'Balanced']]),
        num(w.data.pattern, 'maxPerRun', 'Max/run (0=none)'),
        sel(() => w.rigging, (v) => { w.rigging = v; }, 'Rigging', [['ground', 'Ground'], ['flown', 'Flown']]),
        num(w, 'canvasX', 'Canvas X'), num(w, 'canvasY', 'Canvas Y'),
        el('button', { class: 'small', text: 'Show map', onclick: () => { selectedWall = w.id; drawResults(); } }),
        el('button', { class: 'small', text: 'Compare to live wall', onclick: () => compare(w.id) }),
        el('button', { class: 'small', text: 'Remove', onclick: () => { project.walls = project.walls.filter((x) => x !== w); draw(); schedule(); } })));
    });
    wl.append(el('button', { class: 'small', text: 'Add wall', onclick: () => { const id = uid('wall'); project.walls.push({ id, name: `Wall ${project.walls.length + 1}`, code: '', cols: 4, rows: 3, panelTypeID: project.panelTypes[0]?.id ?? null, processorID: project.processors[0]?.id ?? null, disabled: [], rigging: 'ground', canvasX: 0, canvasY: 0,
      data: { custom: false, pattern: { preset: 'recommend', start: 'auto', chunk: 'lines', maxPerRun: 0 }, runs: [] }, power: { custom: false, pattern: { preset: 'recommend', start: 'auto', chunk: 'lines', maxPerRun: 0 }, runs: [] } }); selectedWall = id; draw(); schedule(); } }));
    root.append(wl);
    root.append(el('section', { class: 'panel full', id: 'results' }));
    schedule();
  }

  function drawResults() {
    const r = $('results'); if (!r || !result) return; r.replaceChildren(el('h2', { text: 'Checks' }));
    const a = result.analysis; const sm = a.summary;
    r.append(el('p', { class: sm.error ? 'err' : 'note', text: sm.error ? `${sm.error} error(s), ${sm.warning} warning(s)` : `No errors. ${sm.warning} warning(s), ${sm.info} note(s).` }));
    if (!a.issues.length) r.append(el('div', { class: 'iss ok', text: 'Nothing to report.' }));
    for (const i of a.issues) r.append(el('div', { class: `iss ${i.level}`, text: `${i.scope}: ${i.message}` }));
    for (const p of a.processors) {
      r.append(el('h3', { text: `${p.name}: ${p.needed} of ${p.available ?? '?'} ports used, ${p.pixelsUsed.toLocaleString()} px${p.spec ? ` of ${p.spec.maxPixels.toLocaleString()}` : ''}` }));
      if (p.unverified && p.unverified.length) r.append(el('p', { class: 'unv', text: 'Unverified catalog figures: ' + p.unverified.join(' | ') }));
      const t = el('table'); t.append(el('tr', {}, ...['Port', 'Panels', 'Pixels', 'Load %', 'Runs'].map((x) => el('th', { text: x }))));
      for (const q of p.ports) t.append(el('tr', {}, ...[q.port + 1, q.panels, q.pixels.toLocaleString(), q.load, q.runs].map((x) => el('td', { text: String(x) }))));
      r.append(t);
    }
    const w = project.walls.find((x) => x.id === selectedWall);
    if (w) { r.append(el('h3', { text: `Data map: ${w.name}` })); const box = el('div', { class: 'svgbox' }); box.innerHTML = result.svgs[w.id] || '<p class="note">No map yet (fix the errors above).</p>'; r.append(box); }
    const pw = result.analysis.walls.find((x) => x.id === selectedWall);
    if (pw && pw.powerRuns.length) { r.append(el('h3', { text: `Power circuits: ${pw.name}` })); const t = el('table'); t.append(el('tr', {}, ...['Circuit', 'Panels', 'Watts', 'Amps'].map((x) => el('th', { text: x }))));
      for (const c of pw.powerRuns) t.append(el('tr', {}, ...[c.index, c.panels, Math.round(c.watts), c.amps == null ? '' : c.amps.toFixed(1)].map((x) => el('td', { text: String(x) })))); r.append(t); }
    const cmp = el('div', { id: 'compare' }); r.append(cmp);
  }

  async function compare(wallId) {
    const out = await call(window.api['plan:compare'](project, wallId)); if (!out) return; selectedWall = wallId; drawResults();
    const box = $('compare'); box.append(el('h3', { text: `Plan vs live wall: ${out.wall}` }));
    for (const x of out.results) box.append(el('div', { class: `iss ${x.level === 'ok' ? 'ok' : x.level}`, text: `${x.field}: plan ${x.plan} / live ${x.live}. ${x.message}` }));
    box.append(el('p', { class: 'note', text: 'Read-only comparison. Nothing is written to the wall.' }));
  }

  // ---- file actions ----
  $('p-new').onclick = async () => { project = await call(window.api['plan:new']()); selectedWall = project.walls[0]?.id; draw(); pmsg('New plan.'); };
  $('p-open').onclick = async () => { const r = await call(window.api['plan:open']()); if (!r || r.cancelled) return; project = r.project; selectedWall = project.walls[0]?.id; draw(); pmsg(r.warnings.length ? r.warnings.join(' ') : `Opened ${r.path}`, r.warnings.length > 0); };
  $('p-save').onclick = async () => { const r = await call(window.api['plan:save'](project)); if (r && r.path) pmsg(`Saved ${r.path}`); };
  $('p-csv-data').onclick = async () => { const r = await call(window.api['plan:csv'](project, 'data')); if (r && r.path) pmsg(`Saved ${r.path}`); };
  $('p-csv-power').onclick = async () => { const r = await call(window.api['plan:csv'](project, 'power')); if (r && r.path) pmsg(`Saved ${r.path}`); };
})();
