// .ledwall-compatible project model. Reading is tolerant (missing keys default); unknown keys are preserved on write so we never
// destroy data another tool wrote.
import { randomUUID } from 'node:crypto';

export const DEFAULT_SETTINGS = { bitDepth: 8, breakerAmps: 20, derate: 0.8, frameRate: 60, powerBasis: 'max', threePhase: true, units: 'imperial', voltage: '208' };
const arr = (v) => (Array.isArray(v) ? v : []);

export function newWall(over = {}) {
  return { id: randomUUID(), name: 'Wall', code: '', cols: 4, rows: 3, panelTypeID: null, processorID: null, disabled: [], rigging: 'ground', canvasX: 0, canvasY: 0,
    data: { custom: false, pattern: { preset: 'recommend', start: 'auto', chunk: 'lines', maxPerRun: 0 }, runs: [] },
    power: { custom: false, pattern: { preset: 'recommend', start: 'auto', chunk: 'lines', maxPerRun: 0 }, runs: [] }, ...over };
}
export function newProject(name = 'Untitled') {
  return { name, client: '', venue: '', designer: '', settings: { ...DEFAULT_SETTINGS }, panelTypes: [], walls: [], processors: [], servers: [], processorProfiles: [] };
}

// Parse text of a .ledwall file. Returns {project, warnings}. Throws on non-JSON or missing walls array.
export function parseLedwall(text) {
  let raw; try { raw = JSON.parse(text); } catch (e) { throw new Error('Not a valid .ledwall file (JSON parse failed): ' + e.message); }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.walls)) throw new Error('Not a .ledwall project (no walls array)');
  const warnings = [];
  const p = { ...raw };
  p.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  p.panelTypes = arr(raw.panelTypes); p.processors = arr(raw.processors); p.servers = arr(raw.servers); p.processorProfiles = arr(raw.processorProfiles);
  p.walls = raw.walls.map((w) => {
    const base = newWall();
    const wall = { ...base, ...w, data: { ...base.data, ...(w.data || {}) }, power: { ...base.power, ...(w.power || {}) } };
    wall.data.pattern = { ...base.data.pattern, ...(w.data?.pattern || {}) }; wall.power.pattern = { ...base.power.pattern, ...(w.power?.pattern || {}) };
    wall.disabled = arr(w.disabled); wall.data.runs = arr(wall.data.runs); wall.power.runs = arr(wall.power.runs);
    if (w.split || (w.zones && w.zones.length)) warnings.push(`Wall "${w.name}" uses split sections/zones: not supported yet, treated as one section.`);
    if (wall.power.pattern.fer > 1) warnings.push(`Wall "${w.name}" uses ${wall.power.pattern.fer}-fer power chains: not modelled, treated as single chains.`);
    return wall;
  });
  return { project: p, warnings };
}
export const serializeLedwall = (project) => JSON.stringify(project, null, 2) + '\n';
export const panelOf = (p, wall) => p.panelTypes.find((t) => t.id === wall.panelTypeID)?.spec || null;
export const processorOf = (p, wall) => p.processors.find((x) => x.id === wall.processorID) || null;
export const enabledCells = (wall) => {
  const off = new Set(wall.disabled.map((d) => `${d.c},${d.r}`)); const out = [];
  for (let c = 0; c < wall.cols; c++) for (let r = 0; r < wall.rows; r++) if (!off.has(`${c},${r}`)) out.push({ c, r });
  return out;
};
