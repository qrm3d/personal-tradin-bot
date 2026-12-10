import { panelOf } from './model.mjs';
const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

// One row per data run: where to plug each cable.
export function dataCableCsv(project, analysis) {
  const rows = [['Processor', 'Port', 'Wall', 'Run', 'Panels', 'Pixels', 'First panel (col,row)', 'Last panel (col,row)']];
  for (const wr of analysis.walls) for (const r of wr.dataRuns) {
    const proc = analysis.processors.find((p) => p.ports.some((q) => q.port === r.port) && project.walls.find((w) => w.id === wr.id)?.processorID === p.id);
    const f = r.cells[0], l = r.cells[r.cells.length - 1];
    rows.push([proc?.name || '', r.port != null ? r.port + 1 : '', wr.name, r.index, r.panels, r.pixels, f ? `${f.c + 1},${f.r + 1}` : '', l ? `${l.c + 1},${l.r + 1}` : '']);
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n') + '\n';
}
export function powerCsv(project, analysis) {
  const rows = [['Wall', 'Circuit', 'Panels', 'Watts (max)', 'Amps']];
  for (const wr of analysis.walls) for (const r of wr.powerRuns) rows.push([wr.name, r.index, r.panels, Math.round(r.watts), r.amps == null ? '' : r.amps.toFixed(1)]);
  return rows.map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

// SVG data map of one wall: panels coloured by run, numbered in chain order, row 0 at the bottom (viewed from audience side).
const PALETTE = ['#4F8CFF', '#FF9F43', '#2ED573', '#A29BFE', '#FF6B81', '#1DD1A1', '#FECA57', '#54A0FF'];
export function dataMapSvg(project, wallResult, wall) {
  const cell = 44, pad = 10, W = wall.cols * cell + pad * 2, H = wall.rows * cell + pad * 2;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="sans-serif" font-size="10">`, `<rect width="${W}" height="${H}" fill="#14161a"/>`];
  const X = (c) => pad + c * cell, Y = (r) => pad + (wall.rows - 1 - r) * cell;
  wall.disabled.forEach((d) => out.push(`<rect x="${X(d.c)}" y="${Y(d.r)}" width="${cell - 2}" height="${cell - 2}" fill="none" stroke="#555" stroke-dasharray="3"/>`));
  wallResult.dataRuns.forEach((run, ri) => {
    const col = PALETTE[ri % PALETTE.length];
    run.cells.forEach((c, i) => out.push(`<rect x="${X(c.c)}" y="${Y(c.r)}" width="${cell - 2}" height="${cell - 2}" fill="${col}" fill-opacity="0.35" stroke="${col}"/><text x="${X(c.c) + 4}" y="${Y(c.r) + 14}" fill="#fff">${i + 1}</text>`));
    if (run.cells.length) { const f = run.cells[0]; out.push(`<text x="${X(f.c) + 4}" y="${Y(f.r) + cell - 8}" fill="#fff" font-weight="bold">P${run.port != null ? run.port + 1 : '?'}</text>`); }
  });
  out.push('</svg>'); return out.join('');
}
