import { connect } from 'node:net';
import { UserError } from './errors.js';

const AUTH = 3, COMMAND = 2, END_MARKER = 100;
const FRAGMENT = 4096;
const TIMEOUT_MS = 8000;

function packet(id, type, body) {
  const text = Buffer.from(body);
  const buf = Buffer.alloc(14 + text.length);
  buf.writeInt32LE(10 + text.length, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  text.copy(buf, 12);
  return buf;
}

// Hält eine einzige Verbindung offen: Minecraft schreibt sonst bei jeder Abfrage zwei Zeilen ins Log.
export function createRcon({ host, port, password }) {
  let connection = null;
  let queue = Promise.resolve();

  async function open() {
    const socket = connect({ host, port });
    let buffer = Buffer.alloc(0);
    let waiting = null;

    const fail = (err) => {
      socket.destroy();
      if (connection?.socket === socket) connection = null;
      waiting?.reject(err);
      waiting = null;
    };
    socket.on('error', fail);
    socket.on('close', () => fail(new Error('RCON-Verbindung getrennt')));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const end = 4 + buffer.readInt32LE(0);
        if (buffer.length < end) break;
        waiting?.onPacket(buffer.readInt32LE(4), buffer.subarray(12, end - 2));
        buffer = buffer.subarray(end);
      }
    });

    const request = (send, onPacket) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error('RCON antwortet nicht')), TIMEOUT_MS);
      const settle = (fn) => (value) => { clearTimeout(timer); waiting = null; fn(value); };
      waiting = { reject: settle(reject), onPacket: (id, body) => onPacket(id, body, settle(resolve), settle(reject)) };
      socket.write(send);
    });

    await request(packet(1, AUTH, password), (id, _body, resolve, reject) => {
      if (id !== -1) return resolve();
      reject(new UserError(502, 'Das RCON-Passwort stimmt nicht. Prüfe RCON_PASSWORD im Stack.'));
      socket.destroy();
    });

    connection = {
      socket,
      run(command) {
        const parts = [];
        return request(packet(2, COMMAND, command), (id, body, resolve) => {
          if (id === 3) return resolve(Buffer.concat(parts).toString());
          parts.push(body);
          if (parts.length > 1) return;
          if (body.length < FRAGMENT) return resolve(body.toString());
          // Lange Antworten kommen in Stücken ohne Ende-Zeichen, die Antwort auf dieses Paket markiert das Ende.
          socket.write(packet(3, END_MARKER, ''));
        });
      },
    };
    return connection;
  }

  return (command) => {
    const result = queue.then(async () => (connection ?? await open()).run(command));
    queue = result.catch(() => {});
    return result;
  };
}
