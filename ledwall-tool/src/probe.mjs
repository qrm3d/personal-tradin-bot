// READ-ONLY probe. Discovers NovaStar devices on the LAN and opens a TCP session.
// It sends NO configuration writes. Output is for pasting back to the developer.
import { findNetDevices, net, TCP_PORT, UDP_PORT } from '@novastar/net';

const target = process.argv[2]; // optional: skip discovery, e.g. 192.168.0.10
console.log(`UDP discovery port ${UDP_PORT}, TCP register port ${TCP_PORT}`);

const addrs = target ? [target] : await findNetDevices();
console.log('Found:', addrs.length ? addrs : 'nothing (check subnet / firewall / multicast)');

for (const a of addrs) {
  try {
    const s = net.open(a);
    s.connection.on?.('error', (e) => console.error(a, 'conn error:', e.message));
    console.log(a, 'TCP session opened (no commands sent)');
  } catch (e) {
    console.error(a, 'open failed:', e.message);
  }
}
setTimeout(() => { net.release(); process.exit(0); }, 3000);
