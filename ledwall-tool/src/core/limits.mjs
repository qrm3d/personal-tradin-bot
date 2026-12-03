// Single source of truth for what the app may ever write, and the allowed ranges.
// Gamma range 1.0-4.0 is an ASSUMPTION (library stores gamma*10 in one byte); verify on hardware.
export const TEST_PATTERNS = { Red: 2, Green: 3, Blue: 4, White: 5, HorizontalLines: 6, VerticalLines: 7, DiagonalLines: 8, GrayRamp: 9 };
export const LIMITS = { brightness: { min: 0, max: 100 }, gamma: { min: 1.0, max: 4.0 } };
export const BIG_BRIGHTNESS_DROP = 30; // points; extra warning
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function validateChange(c) {
  const errors = []; const warnings = [];
  const keys = Object.keys(c || {});
  if (!keys.length) errors.push('Nothing to change');
  for (const k of keys) if (!['brightness', 'gamma', 'displayMode'].includes(k)) errors.push(`Not allowed to write "${k}"`);
  if ('brightness' in c) {
    if (!isNum(c.brightness) || c.brightness < LIMITS.brightness.min || c.brightness > LIMITS.brightness.max) errors.push('Brightness must be 0-100');
    else if (c.brightness === 0) warnings.push('Brightness 0 turns the wall dark.');
  }
  if ('gamma' in c && (!isNum(c.gamma) || c.gamma < LIMITS.gamma.min || c.gamma > LIMITS.gamma.max)) errors.push('Gamma must be 1.0-4.0');
  if ('displayMode' in c) {
    if (!Object.values(TEST_PATTERNS).includes(c.displayMode)) errors.push('Display mode must be one of the listed test patterns');
    else warnings.push('A test pattern replaces the live picture until you restore.');
  }
  return { errors, warnings };
}

// ---- brightness quantisation (mirrors @novastar/screen: read = round(byte*1e4/255)/100 ; write = ceil(pct*255/100)) ----
// A naive read->write round trip drifts upward for 125 of 256 byte values (found by simulation), so restores must be byte-exact.
export const percentFromByte = (b) => Math.round(b * 1e4 / 255) / 100;
export const byteFromPercent = (p) => Math.ceil(Math.max(0, Math.min(100, p)) * 255 / 100);
export const exactRestorePercent = (readPct) => { const b = Math.round(readPct * 255 / 100); return b <= 0 ? 0 : b * 100 / 255 - 1e-9; };
export const SAFETY_DEFAULTS = { brightnessCeiling: 100, maxRaise: 25, keepSeconds: 20, rampDelayMs: 300 };
