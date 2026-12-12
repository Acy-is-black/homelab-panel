// Kleinster Minecraft-Spieler, der nur dasteht. Für test/live/check.js, Paketnummern von Minecraft 26.4 (Data Generator → reports/packets.json).
import { connect } from 'node:net';

const varint = (n) => { const out = []; do { out.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return Buffer.from(out); };
const string = (text) => Buffer.concat([varint(Buffer.byteLength(text)), Buffer.from(text)]);

function readVarint(buf, at = 0) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (at + i >= buf.length) return null;
    value |= (buf[at + i] & 127) << (7 * i);
    if (buf[at + i] < 128) return { value, next: at + i + 1 };
  }
  throw new Error('Kaputte Zahl im Paket');
}

// onPacket(id, body, send)
function open(onPacket) {
  const socket = connect(25565, '127.0.0.1');
  let buffer = Buffer.alloc(0);
  const send = (id, ...parts) => {
    const body = Buffer.concat([varint(id), ...parts]);
    socket.write(Buffer.concat([varint(body.length), body]));
  };
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (let head; (head = readVarint(buffer)) && buffer.length >= head.next + head.value;) {
      const packet = buffer.subarray(head.next, head.next + head.value);
      buffer = buffer.subarray(head.next + head.value);
      const { value: id, next } = readVarint(packet);
      onPacket(id, packet.subarray(next), send);
    }
  });
  const hello = (protocol, state) => send(0, varint(protocol), string('localhost'), Buffer.from([0x63, 0xdd]), varint(state));
  return { socket, send, hello };
}

const protocol = () => new Promise((resolve, reject) => {
  const { socket, send, hello } = open((id, body) => { resolve(Number(body.toString().match(/"protocol":(\d+)/)[1])); socket.end(); });
  socket.on('error', reject);
  hello(0, 1);
  send(0);
});

export async function join(name) {
  const version = await protocol();
  let phase = 'login', seen = '';
  return new Promise((resolve, reject) => {
    // Text, Zeit, Salz, keine Signatur, keine gelesenen Nachrichten
    const say = (text) => {
      const time = Buffer.alloc(8);
      time.writeBigInt64BE(BigInt(Date.now()));
      send(9, string(text), time, Buffer.alloc(8), Buffer.alloc(1), varint(0), Buffer.alloc(3), Buffer.alloc(1));
    };
    const { socket, send, hello } = open((id, body) => {
      if (phase === 'login') {
        if (id === 0) reject(new Error(`${name} darf nicht rein: ${body}`));
        if (id === 6) send(5);
        if (id === 2) { send(3); phase = 'configuration'; }
      } else if (phase === 'configuration') {
        if (id === 2) reject(new Error(`${name} fliegt raus: ${body}`));
        if (id === 4) send(4, body);
        if (id === 5) send(5, body);
        if (id === 15) send(7, varint(0));
        if (id === 3) { send(3); phase = 'play'; }
      } else {
        if (id === 33) console.log(`${name} getrennt: ${body}`);
        if (id === 46) send(28, body);
        if (id === 74) send(0, varint(readVarint(body).value));
        if (id === 51) { send(44); resolve({ say, respawn: () => send(12, varint(0)), leave: () => socket.end(), saw: (text) => seen.includes(text) }); }
        if (body.length < 2000) seen += body.toString();
      }
    });
    socket.on('error', reject);
    socket.on('close', () => reject(new Error(`${name}: Verbindung zu`)));
    hello(version, 2);
    send(0, string(name), Buffer.alloc(16));
  });
}
