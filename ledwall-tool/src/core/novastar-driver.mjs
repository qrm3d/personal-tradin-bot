// Read-only (see NOTE on connect) NovaStar driver built on the reverse-engineered @novastar/* packages.
// UNVERIFIED on VX Pro hardware. Every method here must only read.
// The safety test (test/readonly.test.mjs) fails if a write-like method is added.
import { findNetDevices, net } from '@novastar/net';
import { ScreenConfigurator } from '@novastar/screen';

async function first(gen) { for await (const v of gen) return v; return null; }

export class NovaStarReadOnlyDriver {
  readonly = true;
  async discover() { return findNetDevices(); }
  // NOTE: reload() is NOT purely passive. The library starts enumeration with a broadcast
  // SetSortOrder(255) write (address 0x01000000), the same as NovaLCT does on connect. It is the only
  // protocol write this driver performs; test/protocol-audit.test.mjs enforces that.
  // The timeout guards against a misbehaving device that never ends enumeration (seen in simulation).
  constructor({ connectTimeoutMs = 20000 } = {}) { this.connectTimeoutMs = connectTimeoutMs; }
  async connect(addr) {
    this.addr = addr;
    this.session = net.open(addr);
    this.cfg = new ScreenConfigurator(this.session);
    let timer;
    try {
      await Promise.race([
        this.cfg.reload(),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`Connect timed out after ${this.connectTimeoutMs} ms (device kept answering enumeration)`)), this.connectTimeoutMs); }),
      ]);
    } catch (e) {
      // A device with no/invalid screen layout (e.g. a fresh unit) makes reload() throw AFTER enumeration succeeded.
      // Keep the connection: the device is real and useful for diagnostics; report the layout problem instead of failing.
      if (/Invalid screen c(onfig|fg)|Unknown header type|Invalid cabinetsPerPort/.test(String(e.message)) && this.cfg.devices.length) this.configError = e.message;
      else { net.close(addr); this.cfg = null; throw e; }
    } finally { clearTimeout(timer); }
  }
  async snapshot() {
    if (!this.cfg) throw new Error('not connected');
    const c = this.cfg;
    const safe = async (f) => { try { return await f(); } catch (e) { return { error: e.message }; } };
    return {
      address: this.addr,
      mock: false,
      configError: this.configError || null,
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
