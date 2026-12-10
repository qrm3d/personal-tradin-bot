// Plan vs live wall (READ-ONLY). Compares only what the live "simple screen" layout exposes: cabinet grid, pixels per cabinet,
// port count and cabinets per port. Differences are reported, never "fixed".
import { panelOf } from './model.mjs';

export function compareWallToLive(project, wall, wallResult, snapshot) {
  const out = []; const add = (level, field, plan, live, msg) => out.push({ level, field, plan, live, message: msg });
  const panel = panelOf(project, wall);
  if (!snapshot || !snapshot.screens || !snapshot.screens.length) { add('warning', 'screen', 'configured', 'none', snapshot?.configError ? `Live device has no valid screen layout (${snapshot.configError})` : 'Live device reports no screens'); return out; }
  if (snapshot.screens.length > 1) add('info', 'screens', 1, snapshot.screens.length, 'Device has several screens; comparing the first one');
  const s = snapshot.screens[0];
  // Never report "undefined" as a finding: if the live layout fields are not present (mock device, unfamiliar layout type) say so.
  if (![s.ScanBdCols, s.ScanBdRows, s.PixelColsInScanBd, s.PixelRowsInScanBd].every((v) => typeof v === 'number')) {
    add('warning', 'live layout', 'available', 'not available', 'The device did not report a cabinet grid (mock data, or a layout type this tool cannot compare yet)'); return out;
  }
  if (s.Type !== undefined && s.Type !== 0 && s.PortScanBdInfoList === undefined) add('info', 'type', 'simple', s.Type, 'Live screen is not a simple single-grid layout; limited comparison');
  if (s.ScanBdCols !== wall.cols) add('error', 'columns', wall.cols, s.ScanBdCols, `Plan has ${wall.cols} columns, wall is configured for ${s.ScanBdCols}`);
  if (s.ScanBdRows !== wall.rows) add('error', 'rows', wall.rows, s.ScanBdRows, `Plan has ${wall.rows} rows, wall is configured for ${s.ScanBdRows}`);
  if (panel) {
    if (s.PixelColsInScanBd !== panel.pxW || s.PixelRowsInScanBd !== panel.pxH) add('error', 'pixels per cabinet', `${panel.pxW}x${panel.pxH}`, `${s.PixelColsInScanBd}x${s.PixelRowsInScanBd}`, 'Cabinet pixel size differs from the plan');
  }
  const livePorts = (s.PortScanBdInfoList || []).map((p) => ({ port: p.PortIndex, cabinets: (p.ScanBdEndColNo - p.ScanBdBegColNo) * (p.ScanBdEndRowNo - p.ScanBdBegRowNo) }));
  const planPorts = {}; for (const r of wallResult.dataRuns) if (r.port != null) planPorts[r.port] = (planPorts[r.port] || 0) + r.panels;
  const planCounts = Object.keys(planPorts).length;
  if (livePorts.length && livePorts.length !== planCounts) add('warning', 'ports used', planCounts, livePorts.length, `Plan uses ${planCounts} port(s), wall layout uses ${livePorts.length}`);
  const lmax = Math.max(0, ...livePorts.map((p) => p.cabinets)), pmax = Math.max(0, ...Object.values(planPorts));
  if (livePorts.length && lmax !== pmax) add('warning', 'cabinets per port (max)', pmax, lmax, 'Largest port load differs (NovaLCT layouts and plan wiring may group cabinets differently)');
  if (!out.length) add('ok', 'layout', 'matches', 'matches', 'Plan and live wall agree on grid, cabinet size and port loading');
  return out;
}
