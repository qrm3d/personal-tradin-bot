// Wiring-run generation. Clean-room implementation of the algorithms DOCUMENTED by samandrsn/ledwalltool
// (N/S/Z/U/C/center-out presets; lines/fill/balanced chunking; recommend scoring). Cell(c,r): c from left, r from bottom.
// Interpretation notes where the reference was ambiguous are marked INTERPRETED. Correctness is checked by invariants
// (test/routing.test.mjs), not by byte-for-byte parity with the reference app.
import { enabledCells } from './model.mjs';

export const SHAPES = {
  recommend: { vertical: true, serpentine: true }, snakeV: { vertical: true, serpentine: true }, snakeH: { vertical: false, serpentine: true },
  rasterV: { vertical: true, serpentine: false }, rasterH: { vertical: false, serpentine: false },
  uV: { vertical: true, serpentine: true, evenLines: true }, cH: { vertical: false, serpentine: true, evenLines: true },
  centerV: { vertical: true, serpentine: true, fromCenter: true }, centerH: { vertical: false, serpentine: true, fromCenter: true },
};
export const PRESET_LABELS = { recommend: 'Recommended', snakeV: 'N (vertical snake)', snakeH: 'S (horizontal snake)', rasterV: 'Straight vertical', rasterH: 'Z (straight horizontal)',
  uV: 'U (vertical, returns to start edge)', cH: 'C (horizontal, returns to start side)', centerV: 'Center-out vertical', centerH: 'Center-out horizontal' };

export function resolvedStart(wall, start) {
  if (!start || start === 'auto') return wall.rigging === 'flown' ? 'topLeft' : 'bottomLeft';
  return start;
}

// Lines of cells (columns when vertical, rows when horizontal), ordered by start corner. Each line is ordered from the start edge.
export function lines(wall, vertical, start) {
  const on = new Set(enabledCells(wall).map((c) => `${c.c},${c.r}`));
  const top = start.startsWith('top'), right = start.endsWith('Right');
  const out = [];
  if (vertical) {
    const cols = [...Array(wall.cols).keys()]; if (right) cols.reverse();
    for (const c of cols) { const rs = [...Array(wall.rows).keys()]; if (top) rs.reverse(); const l = rs.filter((r) => on.has(`${c},${r}`)).map((r) => ({ c, r })); if (l.length) out.push(l); }
  } else {
    const rows = [...Array(wall.rows).keys()]; if (top) rows.reverse();
    for (const r of rows) { const cs = [...Array(wall.cols).keys()]; if (right) cs.reverse(); const l = cs.filter((c) => on.has(`${c},${r}`)).map((c) => ({ c, r })); if (l.length) out.push(l); }
  }
  return out;
}
const snake = (ls, serp) => ls.map((l, i) => (serp && i % 2 === 1 ? [...l].reverse() : l));
const flat = (ls) => ls.flat();

export function chunk(ls, cap, mode, { serpentine = true, evenLines = false } = {}) {
  if (cap < 1) return [];
  if (mode === 'fill' || mode === 'balanced') {
    const path = flat(snake(ls, serpentine)); const total = path.length; if (!total) return [];
    const size = mode === 'fill' ? cap : Math.ceil(total / Math.ceil(total / cap));
    const runs = []; for (let i = 0; i < total; i += size) runs.push(path.slice(i, i + size)); return runs;
  }
  // lines mode: pack whole lines greedily; each run snakes its own lines so every run starts at the same edge
  const groups = []; let cur = [], n = 0;
  const flush = () => { if (cur.length) groups.push(cur); cur = []; n = 0; };
  for (const l of ls) {
    if (l.length > cap) { flush(); for (let i = 0; i < l.length; i += cap) groups.push([l.slice(i, i + cap)]); continue; }
    if (n + l.length > cap) flush();
    cur.push(l); n += l.length;
  }
  flush();
  if (evenLines) for (let i = 0; i < groups.length; i++) {
    if (groups[i].length > 1 && groups[i].length % 2 === 1) {
      const carry = groups[i].pop(); const nextSize = groups[i + 1] ? groups[i + 1].reduce((a, l) => a + l.length, 0) : Infinity;
      // carry into the next run only if it still fits under the cap; otherwise it becomes its own run (cap always wins over even-lines)
      if (groups[i + 1] && nextSize + carry.length <= cap) groups[i + 1].unshift(carry); else groups.splice(i + 1, 0, [carry]);
    }
  }
  return groups.map((g) => flat(snake(g, serpentine)));
}

export function generate(wall, wiring, cap) {
  const pat = wiring.pattern || {}; const preset = pat.preset || 'recommend';
  const start = resolvedStart(wall, pat.start); const eff = pat.maxPerRun > 0 ? Math.min(cap, pat.maxPerRun) : cap;
  if (eff < 1) return [];
  if (preset === 'recommend') {
    let best = null;
    for (const [vertical, mode] of [[true, 'lines'], [true, 'balanced'], [false, 'lines'], [false, 'balanced']]) {
      const runs = chunk(lines(wall, vertical, start), eff, mode);
      const score = runs.length * 100 + (mode === 'balanced' ? 30 : 0) + (vertical ? 0 : 1);
      if (!best || score < best.score) best = { score, runs };
    }
    return best ? best.runs : [];
  }
  const sh = SHAPES[preset] || SHAPES.snakeV; let ls = lines(wall, sh.vertical, start);
  if (sh.fromCenter) { // INTERPRETED: split lines at the middle, run outward from the center in both directions, each half chunked separately
    const mid = Math.floor((ls.length + 1) / 2); const a = ls.slice(0, mid).reverse(), b = ls.slice(mid);
    return [...chunk(a, eff, pat.chunk || 'lines', sh), ...chunk(b, eff, pat.chunk || 'lines', sh)];
  }
  return chunk(ls, eff, pat.chunk || 'lines', sh);
}

// Runs for a wall: custom hand-wired runs (kept if in-bounds and enabled), else generated.
export function resolveRuns(wall, wiring, cap) {
  if (wiring.custom) {
    const on = new Set(enabledCells(wall).map((c) => `${c.c},${c.r}`));
    return wiring.runs.map((r) => ({ cells: arrCells(r.cells).filter((c) => on.has(`${c.c},${c.r}`)), port: r.port ?? null })).filter((r) => r.cells.length);
  }
  return generate(wall, wiring, cap).map((cells) => ({ cells, port: null }));
}
const arrCells = (c) => (Array.isArray(c) ? c : []);
