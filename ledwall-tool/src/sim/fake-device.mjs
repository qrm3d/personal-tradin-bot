// Protocol-level fake NovaStar device. Speaks the real wire format (as implemented by @novastar/codec)
// over TCP so the REAL driver + library code path can be exercised with no hardware.
// FIDELITY LIMIT: it is built from the same reverse-engineered understanding as the library, so it validates
// OUR code, unit handling and failure handling, not true VX Pro behavior. Replace/extend it from on-site captures.
import net from 'node:net';
import { Packet, RESPONSE, COMPUTER } from '@novastar/codec';

const PREAMBLE = Buffer.from([0x55, 0xaa]);
const HDR = 18;            // bytes before data
const CRC = 2;

export class FakeDevice {
  // deviceCount: how many controllers answer (dest index 0..n-1). Beyond that: ack=Timeout code, like real daisy-chains.
  // runaway: answer every index (a misbehaving device) to prove the client does not hang forever.
  constructor({ seed = {}, deviceCount = 1, modelId = 25102 /* NSCardTypeEnum.VX600 per library */, runaway = false } = {}) {
    this.deviceCount = deviceCount; this.modelId = modelId; this.runaway = runaway;
    this.mem = new Map();            // `${dest}:${devType}:${port}:${rcv}:${addr}` -> byte
    this.trace = [];                 // every request seen: {io,address,length}
    this.faults = { dropNext: 0, delayMs: 0, ackError: 0, ignoreWrites: false, disconnectOnNextWrite: false, corruptReadback: null };
    for (const [addr, bytes] of Object.entries(seed)) this.poke(Number(addr), Buffer.from(bytes));
    this.sockets = new Set(); this.rcvDefaults = new Map(); this.cards = [];
  }
  // A realistic simple wall: cols x rows cabinets, each pxW x pxH, cabinetsPerPort cabinets per Ethernet port.
  // Layout bytes follow the library's ScreenConfigInfo struct (15 bytes at register 0x02100000... see ADDR below).
  // All receiving cards start with brightness 72% (byte 184) and gamma 2.8 (byte 28).
  static withWall({ cols = 4, rows = 3, pxW = 128, pxH = 128, cabinetsPerPort = 8, brightnessByte = 184, gammaByte = 28, ...rest } = {}) {
    const d = new FakeDevice(rest);
    const portCount = Math.ceil((cols * rows) / cabinetsPerPort);
    d.cards = []; for (let p = 0; p < portCount; p++) for (let r = 0; r < cabinetsPerPort; r++) d.cards.push([0, 1, p, r]);
    const b = Buffer.alloc(15);
    b.writeUInt8(1, 0); b.writeUInt16LE(0, 2); b.writeUInt16LE(0, 4); b.writeUInt16LE(pxW, 6); b.writeUInt16LE(pxH, 8);
    b.writeUInt8(rows, 10); b.writeUInt8(cols, 11); b.writeUInt8(0, 12); b.writeUInt16LE(cabinetsPerPort, 13);
    d.poke(34603008, b, [0, 0, 0, 0]);
    d.rcvDefaults.set(33554433, Buffer.from([brightnessByte]));   // global brightness
    d.rcvDefaults.set(33554432, Buffer.from([gammaByte]));        // gamma * 10
    return d;
  }
  static key(dest, devType, port, rcv, addr) { return `${dest}:${devType}:${port}:${rcv}:${addr}`; }
  poke(address, buf, k = [0, 0, 0, 0]) { for (let i = 0; i < buf.length; i++) this.mem.set(FakeDevice.key(...k, address + i), buf[i]); }
  peek(address, len, k = [0, 0, 0, 0]) {
    const b = Buffer.alloc(len);
    const dflt = k[1] === 1 ? this.rcvDefaults.get(address) : undefined;   // receiving-card registers fall back to wall defaults
    for (let i = 0; i < len; i++) b[i] = this.mem.get(FakeDevice.key(...k, address + i)) ?? (dflt ? dflt[i] ?? 0 : 0);
    return b;
  }
  async listen(port = 0, host = '127.0.0.1') {
    this.server = net.createServer((s) => this.#onConn(s));
    await new Promise((r) => this.server.listen(port, host, r));
    return this.server.address().port;
  }
  async close() { for (const s of this.sockets) s.destroy(); await new Promise((r) => this.server.close(r)); }

  #onConn(sock) {
    this.sockets.add(sock); sock.on('close', () => this.sockets.delete(sock)); sock.on('error', () => {});
    let buf = Buffer.alloc(0);
    sock.on('data', async (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const start = buf.indexOf(PREAMBLE);
        if (start < 0) { buf = Buffer.alloc(0); return; }
        buf = buf.subarray(start);
        if (buf.length < HDR) return;
        const io = buf[10], length = buf.readUInt16LE(16);
        const total = HDR + (io === 1 ? length : 0) + CRC;       // reads carry no data, only a requested length
        if (buf.length < total) return;
        const frame = Buffer.from(buf.subarray(0, total)); buf = buf.subarray(total);
        await this.#handle(sock, frame, io, length);
      }
    });
  }

  async #handle(sock, frame, io, length) {
    const f = this.faults;
    const address = frame.readUInt32LE(12);
    const dest = frame[5], devType = frame[6], port = frame[7], rcv = frame.readUInt16LE(8);
    const k = [dest, devType, port, rcv];
    this.trace.push({ io: io === 1 ? 'W' : 'R', address, length, dest, deviceType: devType, port, rcv, broadcast: dest === 255, ...(io === 1 ? { value: Buffer.from(frame.subarray(HDR, HDR + length)).toString('hex') } : {}) });
    if (f.dropNext > 0) { f.dropNext--; return; }                // simulate lost packet -> client timeout
    if (f.delayMs) await new Promise((r) => setTimeout(r, f.delayMs));
    let data = Buffer.alloc(0), ack = 0;
    if (io === 1) {
      if (f.disconnectOnNextWrite) { f.disconnectOnNextWrite = false; sock.destroy(); return; }
      if (!f.ignoreWrites) {
        const bytes = frame.subarray(HDR, HDR + length);
        // Broadcast to receiving cards (port 255 / card 0xFFFF are wildcards) lands on every matching card, unacknowledged.
        if (devType === 1 && this.cards.length) for (const c of this.cards) { if ((port === 255 || port === c[2]) && (rcv === 0xffff || rcv === c[3])) this.poke(address, bytes, c); }
        else this.poke(address, bytes, k);
      }
      if (dest === 255) return;                                  // broadcasts are never answered
    } else {
      data = this.peek(address, length, k);
      if (address === 2 && devType === 0 && length === 2) data.writeUInt16LE(this.modelId);   // controller model id
      if (f.corruptReadback && f.corruptReadback.address === address) data = Buffer.from(f.corruptReadback.bytes);
    }
    if (dest !== 255 && devType === 0 && dest >= this.deviceCount && !this.runaway) { ack = 1; data = Buffer.alloc(0); }
    if (f.ackError > 0) { f.ackError--; ack = 4; data = Buffer.alloc(0); }  // UnknownCommand
    const resp = new Packet(data.length + Packet.baseSize);
    resp.head = RESPONSE; resp.ack = ack; resp.serno = frame[3]; resp.source = frame[5]; resp.destination = COMPUTER;
    resp.deviceType = frame[6]; resp.port = frame[7]; resp.rcvIndex = frame.readUInt16LE(8); resp.io = io;
    resp.address = address; resp.length = data.length; data.copy(resp.data);
    Packet.crc(resp, true);
    sock.write(Packet.raw(resp));
  }
}
