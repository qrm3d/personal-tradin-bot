// Mock processor for developing/testing the UI with no hardware.
// Mirrors the snapshot shape that NovaStarReadOnlyDriver returns.
export class MockDriver {
  readonly = true;
  constructor() { this.addr = 'mock://vx600-pro'; }
  async discover() { return [this.addr]; }
  async connect(addr = this.addr) { this.connected = addr; }
  async snapshot() {
    if (!this.connected) throw new Error('not connected');
    return {
      address: this.connected,
      mock: true,
      devices: [{ index: 0, model: 'MOCK VX600 Pro', firmware: 'n/a' }],
      screens: [{ index: 0, width: 1920, height: 1080, cabinets: 120 }],
      brightness: 72,
      gamma: 2.8,
      displayMode: 'Normal',
      hwStatus: [{ card: 0, temperatureC: 41.5, voltageV: 5.0 }],
    };
  }
  async close() { this.connected = null; }
}
