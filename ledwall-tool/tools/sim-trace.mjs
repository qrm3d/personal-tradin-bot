import { FakeDevice } from '../src/sim/fake-device.mjs';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';
const dev = new FakeDevice(); const port = await dev.listen();
const d = new NovaStarWriteDriver();
try { await Promise.race([d.connect(`127.0.0.1:${port}`), new Promise((_, r) => setTimeout(() => r(new Error('connect timeout 15s')), 15000))]); console.log('connected'); console.log(JSON.stringify(await d.snapshot(), null, 1).slice(0, 600)); }
catch (e) { console.log('ERR', e.message); }
console.log('requests seen:', dev.trace.length); console.log(dev.trace.slice(0, 25));
await d.close().catch(() => {}); await dev.close(); process.exit(0);
