// Standalone simulated VX600 wall for off-site development. Point the REAL app at it:
//   terminal 1: npm run sim            (listens on 127.0.0.1:5200)
//   terminal 2: npm run start          then Connect to  127.0.0.1:5200   (discovery is UDP and is not simulated)
import { FakeDevice } from '../src/sim/fake-device.mjs';
const port = Number(process.argv[2] || 5200);
const dev = FakeDevice.withWall();
await dev.listen(port);
console.log(`Simulated 4x3-cabinet VX600 wall on 127.0.0.1:${port} (brightness 72.16%, gamma 2.8). Ctrl-C to stop.`);
let n = 0; setInterval(() => { if (dev.trace.length !== n) { for (const t of dev.trace.slice(n)) if (t.io === 'W') console.log('WRITE', `0x${t.address.toString(16)}`, t.value, t.broadcast ? '(broadcast)' : ''); n = dev.trace.length; } }, 300);
