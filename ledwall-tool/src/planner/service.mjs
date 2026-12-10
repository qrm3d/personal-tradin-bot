// Shared by Electron main and the tests: everything the Plan tab needs, as pure functions over a project object.
import { newProject, newWall, parseLedwall, serializeLedwall } from './model.mjs';
import { analyze } from './analysis.mjs';
import { dataCableCsv, powerCsv, dataMapSvg } from './exports.mjs';
import { compareWallToLive } from './compare.mjs';
import { PROCESSORS } from './catalog.mjs';
import { PRESET_LABELS } from './routing.mjs';

export function starterProject() {
  const p = newProject('Untitled Plan');
  // Panel numbers are deliberately BLANK: a plan with invented specs is worse than none. Analysis flags what is missing.
  p.panelTypes.push({ id: 'panel-1', spec: { mfr: '', name: 'New panel', pxW: 0, pxH: 0, mmW: 500, mmH: 500, mmD: 80, kg: 0, wMax: 0, wAvg: 0, maxPerPort: 0, maxPerPowerLink: 0, verified: false } });
  p.processors.push({ id: 'proc-1', name: 'VX600 Pro', number: '1', model: 'novaVX600Pro', inputW: 1920, inputH: 1080, portPixelsOverride: 0, sourceID: null, sourceOutput: 0 });
  p.walls.push(newWall({ id: 'wall-1', name: 'Main Wall', cols: 8, rows: 4, panelTypeID: 'panel-1', processorID: 'proc-1' }));
  return p;
}
export const catalogInfo = () => ({ processors: Object.entries(PROCESSORS).map(([model, s]) => ({ model, name: `${s.vendor} ${s.name}` })), presets: PRESET_LABELS });

export function runPlan(project) {
  const analysis = analyze(project); const svgs = {};
  for (const wr of analysis.walls) { const w = project.walls.find((x) => x.id === wr.id); if (w && wr.dataRuns.length) svgs[w.id] = dataMapSvg(project, wr, w); }
  // runs are large; the UI only needs counts, so drop cell lists from the payload
  const slim = { ...analysis, walls: analysis.walls.map((w) => ({ ...w, dataRuns: w.dataRuns.map(({ cells, ...r }) => r), powerRuns: w.powerRuns.map(({ cells, ...r }) => r) })) };
  return { analysis: slim, svgs };
}
export const planCsv = (project, kind) => { const a = analyze(project); return kind === 'power' ? powerCsv(project, a) : dataCableCsv(project, a); };
export function planVsLive(project, wallId, snapshot) {
  const wall = project.walls.find((w) => w.id === wallId) || project.walls[0]; if (!wall) throw new Error('No wall in plan');
  const a = analyze(project); const wr = a.walls.find((w) => w.id === wall.id);
  return { wall: wall.name, results: compareWallToLive(project, wall, wr, snapshot) };
}
export { parseLedwall, serializeLedwall };
