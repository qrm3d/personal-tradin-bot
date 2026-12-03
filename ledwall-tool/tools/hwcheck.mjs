// Usage: node tools/hwcheck.mjs [ip[:port]] [--allow-writes]
// No ip: scans the LAN. Reads first; writes only with --allow-writes AND typing the confirmation phrase.
import readline from 'node:readline/promises';
import { runHwCheck } from '../src/hwcheck.mjs';
import { NovaStarWriteDriver } from '../src/core/novastar-write-driver.mjs';
import { findNetDevices } from '@novastar/net';

const args = process.argv.slice(2); const allowWrites = args.includes('--allow-writes'); let address = args.find((a) => !a.startsWith('--'));
if (!address) { console.log('Scanning LAN (UDP 3800)...'); const f = await findNetDevices(); console.log('Found:', f); address = f[0]; }
if (!address) { console.log('No device. Give an IP: node tools/hwcheck.mjs 192.168.0.10'); process.exit(2); }
if (allowWrites) {
  console.log('\nWRITE TESTS will change brightness by 3 points for a moment and restore it. Brightness is never raised.\nOnly run on a wall you can watch, ideally a spare panel first.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question('Type I AM ON SITE to continue: ')).trim(); rl.close();
  if (a !== 'I AM ON SITE') { console.log('Cancelled. Nothing was written.'); process.exit(1); }
}
const driver = new NovaStarWriteDriver();
let done = false; const bail = async () => { if (done) return; console.log('\nInterrupted: restoring baseline...'); try { process.exitCode = 130; } finally { setTimeout(() => process.exit(130), 3000); } };
process.on('SIGINT', bail);
const report = await runHwCheck({ driver, address, allowWrites, dir: './hwcheck-reports', log: console.log });
done = true;
console.log(`\nSummary: ${JSON.stringify(report.summary)}  baseline restored: ${report.restored}\nReport file (send this back): ${report.file}`);
process.exit(report.summary.fail ? 1 : 0);
