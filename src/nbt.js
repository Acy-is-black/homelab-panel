// Liest NBT, das Dateiformat von Minecraft, und SNBT, die Textform aus "data get".

// Zahlenfelder mit 64 Bit bleiben Rohdaten, sie werden nur für Blöcke gebraucht und dort stückweise gelesen.
export function parseNbt(buf) {
  let at = 0;
  const move = (size) => { at += size; return at - size; };
  const text = () => { const size = buf.readUInt16BE(move(2)); return buf.toString('utf8', move(size), at); };
  const size = () => buf.readInt32BE(move(4));
  const read = {
    1: () => buf.readInt8(move(1)),
    2: () => buf.readInt16BE(move(2)),
    3: () => buf.readInt32BE(move(4)),
    4: () => Number(buf.readBigInt64BE(move(8))),
    5: () => buf.readFloatBE(move(4)),
    6: () => buf.readDoubleBE(move(8)),
    7: () => { const n = size(); return buf.subarray(move(n), at); },
    8: text,
    9: () => { const type = buf[move(1)], list = []; for (let n = size(); n > 0; n--) list.push(read[type]()); return list; },
    10: () => {
      const entries = {};
      for (let type; (type = buf.readUInt8(move(1)));) { const name = text(); entries[name] = read[type](); }
      return entries;
    },
    11: () => { const list = []; for (let n = size(); n > 0; n--) list.push(read[3]()); return list; },
    12: () => { const n = size(); return buf.subarray(move(n * 8), at); },
  };
  move(1);
  text();
  return read[10]();
}

export function parseSnbt(source) {
  const token = /\s*(?:([{}[\],:;])|"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s{}[\],:;"']+))/y;
  let current;
  const next = () => {
    const [, sign, double, single, word] = token.exec(source) ?? [];
    const quoted = double ?? single;
    current = sign ? { sign } : quoted !== undefined ? { value: quoted.replace(/\\(.)/g, '$1'), key: quoted.replace(/\\(.)/g, '$1') } : word !== undefined ? { value: plain(word), key: word } : {};
  };
  const plain = (word) => {
    if (word === 'true' || word === 'false') return Number(word === 'true');
    const number = word.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)[bslfd]?$/i);
    return number ? Number(number[1]) : word;
  };
  const expect = (sign) => { if (current.sign !== sign) throw new Error(`SNBT: ${sign} fehlt`); next(); };
  function list(end, read) {
    while (current.sign !== end) {
      read();
      if (current.sign !== end) expect(',');
    }
    next();
  }
  function value() {
    if (current.sign === '{') {
      const entries = {};
      next();
      list('}', () => { const { key } = current; if (key === undefined) throw new Error('SNBT: Name fehlt'); next(); expect(':'); entries[key] = value(); });
      return entries;
    }
    if (current.sign === '[') {
      const entries = [];
      // "[I; 1, 2]" ist eine Liste aus Zahlen
      if (/^\s*[BIL]\s*;/.test(source.slice(token.lastIndex, token.lastIndex + 8))) { next(); next(); }
      next();
      list(']', () => entries.push(value()));
      return entries;
    }
    if (!('value' in current)) throw new Error('SNBT: Wert fehlt');
    const { value: result } = current;
    next();
    return result;
  }
  next();
  return value();
}
