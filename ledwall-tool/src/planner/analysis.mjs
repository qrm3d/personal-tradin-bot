// Capacity / port / power analysis and checks. Formulas follow the documented rules of samandrsn/ledwalltool
// (port capacity = px/port * 60 / frameRate, halved above 8-bit; panels/port = floor(cap / (pxW*pxH)); circuit capacity =
// volts * breaker * derate / wMax). Anything not in a source is flagged, never defaulted silently.
import { processorSpec, VOLTS, PROCESSORS, PROCESSOR_PROVENANCE } from './catalog.mjs';
import { panelOf, processorOf, enabledCells } from './model.mjs';
import { resolveRuns } from './routing.mjs';

const LEVEL = { error: 3, warning: 2, info: 1 };

export function portCapacity(project, proc, spec) {
  const s = project.settings;
  if (proc && proc.portPixelsOverride > 0) return proc.portPixelsOverride;
  const base = spec ? spec.portPixels : 650000;
  let px = base * 60 / Math.max(1, s.frameRate);
  if (spec ? spec.halfAbove8Bit : true) if (s.bitDepth > 8) px *= 0.5;
  return Math.floor(px);
}
export function circuitCapacity(project, panel) {
  const s = project.settings; const volts = VOLTS[String(s.voltage)] ?? 208;
  let n = Math.floor(volts * s.breakerAmps * s.derate / Math.max(1, panel.wMax));
  if (panel.maxPerPowerLink > 0) n = Math.min(n, panel.maxPerPowerLink);
  return Math.max(1, n);
}

export function analyze(project) {
  const issues = []; const add = (level, scope, message) => issues.push({ level, scope, message });
  const s = project.settings; const volts = VOLTS[String(s.voltage)] ?? null;
  if (volts === null) add('warning', 'project', `Unknown voltage "${s.voltage}", using 208 V.`);
  const result = { walls: [], processors: [], issues };
  const usedPorts = new Map();   // processorID -> [{wall, run, port, panels, pixels}]
  const pxUsed = new Map();

  for (const wall of project.walls) {
    const panel = panelOf(project, wall); const proc = processorOf(project, wall);
    const wr = { id: wall.id, name: wall.name, panelCount: 0, dataRuns: [], powerRuns: [], dataCap: null, powerCap: null };
    result.walls.push(wr);
    if (!panel) { add('error', wall.name, 'No panel type assigned'); continue; }
    if (!(panel.pxW > 0 && panel.pxH > 0)) { add('error', wall.name, 'Panel pixel size is missing or zero'); continue; }
    const spec = proc ? processorSpec(proc.model) : null;
    if (proc && !spec) add('warning', wall.name, `Processor model "${proc.model}" is not in this catalog: using generic 650,000 px/port. Capacity results are unverified.`);
    const cap = portCapacity(project, proc, spec); const px = panel.pxW * panel.pxH;
    let dataCap = Math.floor(cap / px); if (panel.maxPerPort > 0) dataCap = Math.min(dataCap, panel.maxPerPort);
    wr.dataCap = dataCap; wr.panelCount = enabledCells(wall).length;
    if (dataCap < 1) { add('error', wall.name, `One ${panel.name || 'panel'} (${px.toLocaleString()} px) exceeds a port's capacity (${cap.toLocaleString()} px at ${s.frameRate} Hz / ${s.bitDepth}-bit)`); continue; }
    const runs = resolveRuns(wall, wall.data, dataCap);
    wr.dataRuns = runs.map((r, i) => ({ index: i + 1, cells: r.cells, explicitPort: r.port, panels: r.cells.length, pixels: r.cells.length * px }));
    // coverage + duplicates
    const seen = new Map(); for (const r of wr.dataRuns) for (const c of r.cells) { const k = `${c.c},${c.r}`; seen.set(k, (seen.get(k) || 0) + 1); }
    const missing = enabledCells(wall).filter((c) => !seen.has(`${c.c},${c.r}`)).length; const dup = [...seen.values()].filter((v) => v > 1).length;
    if (missing) add('error', wall.name, `${missing} panel(s) have no data connection`);
    if (dup) add('error', wall.name, `${dup} panel(s) are on more than one data run`);
    for (const r of wr.dataRuns) if (r.panels > dataCap) add('error', wall.name, `Data run ${r.index} has ${r.panels} panels (max ${dataCap})`);
    // power (a missing wattage must be an error, never a silent huge capacity)
    if (!(panel.wMax > 0)) { add('error', wall.name, 'Panel max power (W) is missing: power checks are not meaningful until it is entered'); }
    const pcap = panel.wMax > 0 ? circuitCapacity(project, panel) : 0; wr.powerCap = pcap;
    const pruns = pcap > 0 ? resolveRuns(wall, wall.power, pcap) : [];
    wr.powerRuns = pruns.map((r, i) => { const w = r.cells.length * panel.wMax; return { index: i + 1, panels: r.cells.length, watts: w, amps: volts ? w / volts : null, cells: r.cells }; });
    const pseen = new Map(); for (const r of wr.powerRuns) for (const c of r.cells) { const k = `${c.c},${c.r}`; pseen.set(k, (pseen.get(k) || 0) + 1); }
    const pmiss = enabledCells(wall).filter((c) => !pseen.has(`${c.c},${c.r}`)).length;
    if (pmiss && pcap > 0) add('error', wall.name, `${pmiss} panel(s) have no power connection`);
    for (const r of wr.powerRuns) {
      if (r.panels > pcap) add('error', wall.name, `Power run ${r.index} has ${r.panels} panels (max ${pcap})`);
      if (volts && r.amps > s.breakerAmps * s.derate + 1e-6) add('error', wall.name, `Circuit ${r.index}: ${r.amps.toFixed(1)} A exceeds ${s.breakerAmps} A x ${Math.round(s.derate * 100)}%`);
    }
    if (!proc) { add('warning', wall.name, 'Not assigned to a processor'); continue; }
    pxUsed.set(proc.id, (pxUsed.get(proc.id) || 0) + wr.panelCount * px);
    const list = usedPorts.get(proc.id) || []; usedPorts.set(proc.id, list);
    // canvas fit
    const wallW = wall.cols * panel.pxW, wallH = wall.rows * panel.pxH;
    if ((wall.canvasX || 0) < 0 || (wall.canvasY || 0) < 0 || (wall.canvasX || 0) + wallW > proc.inputW || (wall.canvasY || 0) + wallH > proc.inputH)
      add('error', proc.name || 'processor', `${wall.name}: canvas slot ${wallW}x${wallH} at (${wall.canvasX || 0},${wall.canvasY || 0}) does not fit the ${proc.inputW}x${proc.inputH} input`);
    list.push({ wall, wr, px, cap });
  }

  // per-processor port assignment: explicit ports first, others take the next free index, in wall order
  for (const proc of project.processors) {
    const spec = processorSpec(proc.model); const entries = usedPorts.get(proc.id) || [];
    const pr = { id: proc.id, name: proc.name, model: proc.model, ports: [], needed: 0, available: spec ? spec.directPorts : null, pixelsUsed: pxUsed.get(proc.id) || 0, spec: spec ? { ...spec } : null };
    result.processors.push(pr);
    const explicit = new Set(); for (const e of entries) for (const r of e.wr.dataRuns) if (r.explicitPort != null) explicit.add(r.explicitPort);
    let next = 0; const byPort = new Map();
    for (const e of entries) for (const r of e.wr.dataRuns) {
      let port = r.explicitPort; if (port == null) { while (explicit.has(next) || byPort.has(next)) next++; port = next++; }
      r.port = port; const b = byPort.get(port) || { port, runs: 0, pixels: 0, panels: 0 }; b.runs++; b.pixels += r.pixels; b.panels += r.panels; byPort.set(port, b);
    }
    pr.ports = [...byPort.values()].sort((a, b) => a.port - b.port); pr.needed = pr.ports.length ? Math.max(...pr.ports.map((p) => p.port)) + 1 : 0;
    const cap = entries.length ? entries[0].cap : portCapacity(project, proc, spec);
    for (const p of pr.ports) {
      p.load = Math.round(1000 * p.pixels / cap) / 10;
      if (p.pixels > cap) add('error', proc.name, `Port ${p.port + 1}: ${p.pixels.toLocaleString()} px exceeds port capacity ${cap.toLocaleString()} px`);
      if (p.runs > 1) add('warning', proc.name, `Port ${p.port + 1}: shared by ${p.runs} runs`);
    }
    if (spec && pr.needed > spec.directPorts) add('error', proc.name, `Needs ${pr.needed} ports; ${spec.name} has ${spec.directPorts}`);
    if (spec && pr.pixelsUsed > spec.maxPixels) add('error', proc.name, `Pixel load ${pr.pixelsUsed.toLocaleString()} exceeds ${spec.name} capacity ${spec.maxPixels.toLocaleString()}`);
    if (spec && (proc.inputW > spec.maxInputW || proc.inputH > spec.maxInputH)) add('error', proc.name, `Input ${proc.inputW}x${proc.inputH} exceeds model max ${spec.maxInputW}x${spec.maxInputH}`);
    if (!spec) add('warning', proc.name, `Model "${proc.model}" is not in this catalog; port count and capacity cannot be checked.`);
    // overlapping canvas slots
    const rects = entries.map((e) => { const p = panelOf(project, e.wall); return { n: e.wall.name, x: e.wall.canvasX || 0, y: e.wall.canvasY || 0, w: e.wall.cols * p.pxW, h: e.wall.rows * p.pxH }; });
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const a = rects[i], b = rects[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) add('warning', proc.name, `Canvas slots of ${a.n} and ${b.n} overlap (mirrored content)`); }
    if (spec) pr.unverified = Object.entries(PROCESSOR_PROVENANCE).filter(([, v]) => v.status !== 'verified').map(([k, v]) => `${k}: ${v.status} - ${v.note}`);
  }
  // media-server/input checks (subset)
  for (const proc of project.processors) {
    if (!proc.sourceID) { add('info', proc.name, 'No input source assigned'); continue; }
    const srv = project.servers.find((x) => x.id === proc.sourceID);
    if (!srv) continue; const out = srv.outputs?.[proc.sourceOutput || 0];
    if (!out) add('error', proc.name, `Source output ${proc.sourceOutput} does not exist on ${srv.name}`);
    else {
      if (proc.inputW > out.w || proc.inputH > out.h) add('error', proc.name, `Input ${proc.inputW}x${proc.inputH} is larger than source output ${out.w}x${out.h}`);
      if (Math.abs(out.hz - s.frameRate) > 0.01) add('warning', proc.name, `Source output is ${out.hz} Hz but the project frame rate is ${s.frameRate} Hz`);
    }
  }
  issues.sort((a, b) => LEVEL[b.level] - LEVEL[a.level]);
  result.summary = { error: issues.filter((i) => i.level === 'error').length, warning: issues.filter((i) => i.level === 'warning').length, info: issues.filter((i) => i.level === 'info').length };
  return result;
}
