import { connect } from 'node:net';

function varint(value) {
  const out = [];
  do {
    out.push((value & 0x7f) | (value > 0x7f ? 0x80 : 0));
    value >>>= 7;
  } while (value);
  return Buffer.from(out);
}

// Gibt [Wert, nächste Position] zurück oder null, wenn noch Bytes fehlen.
function readVarint(buf, pos) {
  let value = 0;
  for (let shift = 0; shift < 35; shift += 7) {
    if (pos >= buf.length) return null;
    const byte = buf[pos++];
    value |= (byte & 0x7f) << shift;
    if (!(byte & 0x80)) return [value, pos];
  }
  throw new Error('Ungültige Ping-Antwort');
}

const frame = (...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([varint(body.length), body]);
};

export function plainText(component) {
  if (typeof component === 'string') return component.replace(/§./g, '');
  if (Array.isArray(component)) return component.map(plainText).join('');
  return plainText(component?.text ?? '') + plainText(component?.extra ?? []);
}

// Server List Ping: dieselbe Abfrage wie in der Serverliste im Spiel.
export function ping({ host, port }, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const timer = setTimeout(() => socket.destroy(new Error('Ping-Zeitüberschreitung')), timeoutMs);
    let buf = Buffer.alloc(0);
    socket.on('error', reject);
    socket.on('close', () => { clearTimeout(timer); reject(new Error('Ping ohne Antwort')); });
    socket.on('connect', () => {
      const name = Buffer.from(host);
      const portBytes = Buffer.alloc(2);
      portBytes.writeUInt16BE(port);
      socket.write(Buffer.concat([
        frame(varint(0), varint(0), varint(name.length), name, portBytes, varint(1)),
        frame(varint(0)),
      ]));
    });
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        const size = readVarint(buf, 0);
        if (!size || buf.length < size[0] + size[1]) return;
        const [, afterId] = readVarint(buf, size[1]);
        const [length, start] = readVarint(buf, afterId);
        const info = JSON.parse(buf.subarray(start, start + length));
        resolve({
          version: info.version?.name ?? '?',
          motd: plainText(info.description),
          online: info.players?.online ?? 0,
          max: info.players?.max ?? 0,
        });
        socket.end();
      } catch (err) {
        socket.destroy(err);
      }
    });
  });
}
