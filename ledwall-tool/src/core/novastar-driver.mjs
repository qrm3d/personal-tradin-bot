// READ-ONLY NovaStar driver built on the reverse-engineered @novastar/* packages.
// UNVERIFIED on VX Pro hardware. Every method here must only read.
// The safety test (test/readonly.test.mjs) fails if a write-like method is added.
import { findNetDevices, net } from '@novastar/net';
import { ScreenConfigurator } from '@novastar/screen';

async function first(gen) { for await (const v of gen) return v; return null; }

export class NovaStarReadOnlyDriver {
  readonly = true;
  async discover() { return findNetDevices(); }
  async connect(addr) {
    this.addr = addr;
    this.session = net.open(addr);
    this.cfg = new ScreenConfigurator(this.session);
    await this.cfg.reload(); // reads device/screen info from hardware
  }
  async snapshot() {
    if (!this.cfg) throw new Error('not connected');
    const c = this.cfg;
    const safe = async (f) => { try { return await f(); } catch (e) { return { error: e.message }; } };
    return {
      address: this.addr,
      mock: false,
      devices: c.devices.map((d, index) => ({ index, ...d })),
      screens: c.screens.map((s, index) => ({ index, ...s })),
      brightness: await safe(() => c.ReadFirstBrightness()),
      gamma: await safe(() => c.ReadFirstGamma()),
      displayMode: await safe(() => c.ReadFirstDisplayMode()),
      hwStatus: await safe(() => first(c.ReadHWStatus())),
    };
  }
  async close() { if (this.addr) net.close(this.addr); this.cfg = null; }
}
