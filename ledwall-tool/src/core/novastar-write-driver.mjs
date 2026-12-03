// The ONLY place that writes to NovaStar hardware. Allowlist: brightness, gamma, display mode (test pattern).
// No screen/cabinet config save, no factory reset, no firmware. Enforced by test/write-allowlist.test.mjs.
import { NovaStarReadOnlyDriver } from './novastar-driver.mjs';
import { exactRestorePercent } from './limits.mjs';

export class NovaStarWriteDriver extends NovaStarReadOnlyDriver {
  readonly = false;
  async applyChange(change, { restoreDisplayMode, exactRestore } = {}) {
    const c = this.cfg; if (!c) throw new Error('not connected');
    const results = [];
    if ('brightness' in change) results.push(await c.WriteBrightness(exactRestore ? exactRestorePercent(change.brightness) : change.brightness));
    if ('gamma' in change) results.push(await c.WriteGamma(change.gamma));
    if ('displayMode' in change) results.push(await c.WriteDisplayMode(change.displayMode));
    if (restoreDisplayMode !== undefined && typeof restoreDisplayMode === 'number') results.push(await c.WriteDisplayMode(restoreDisplayMode));
    return results;
  }
}
