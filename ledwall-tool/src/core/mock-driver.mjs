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
      screens: [{ index: 0, Type: 0, PixelColsInScanBd: 128, PixelRowsInScanBd: 128, ScanBdCols: 4, ScanBdRows: 3, PortCols: 1, PortRows: 2, SenderIndex: 0, X: 0, Y: 0,
      PortScanBdInfoList: [{ PortIndex: 0, ConnectType: 0, ScanBdBegColNo: 0, ScanBdEndColNo: 4, ScanBdBegRowNo: 0, ScanBdEndRowNo: 2 }, { PortIndex: 1, ConnectType: 0, ScanBdBegColNo: 0, ScanBdEndColNo: 4, ScanBdBegRowNo: 2, ScanBdEndRowNo: 3 }] }],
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
