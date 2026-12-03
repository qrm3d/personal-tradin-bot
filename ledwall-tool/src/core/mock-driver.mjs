// Mock processor for developing/testing the UI with no hardware.
// Mirrors the snapshot shape that NovaStarReadOnlyDriver returns.
import { percentFromByte, byteFromPercent, exactRestorePercent } from './limits.mjs';

export class MockDriver {
  readonly = true; // set false via new MockDriver({writable:true}) in tests
  constructor({ writable = false } = {}) { this.addr = 'mock://vx600-pro'; this.readonly = !writable; this.state = { brightness: percentFromByte(184), gamma: 2.8, displayMode: 11 }; this.failWrites = false; }
  async discover() { return [this.addr]; }
  async connect(addr = this.addr) { this.connected = addr; }
  async snapshot() {
    if (!this.connected) throw new Error('not connected');
    return {
      address: this.connected,
      mock: true,
      devices: [{ index: 0, model: 'MOCK VX600 Pro', firmware: 'n/a' }],
      screens: [{ index: 0, width: 1920, height: 1080, cabinets: 120 }],
      ...this.state,
      hwStatus: [{ card: 0, temperatureC: 41.5, voltageV: 5.0 }],
    };
  }
  async applyChange(change, { restoreDisplayMode, exactRestore } = {}) {
    if (this.readonly) throw new Error('read-only');
    if (this.failWrites) throw new Error('simulated write failure');
    const c = { ...change };
    if ('brightness' in c) c.brightness = percentFromByte(byteFromPercent(exactRestore ? exactRestorePercent(c.brightness) : c.brightness));
    this.writes = (this.writes || 0) + 1;
    Object.assign(this.state, c);
    if (restoreDisplayMode !== undefined) this.state.displayMode = restoreDisplayMode;
  }
  async close() { this.connected = null; }
}
