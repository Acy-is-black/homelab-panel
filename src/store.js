import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

// Kleine JSON-Datei, die auch bei einem Absturz mitten im Schreiben ganz bleibt.
export function createStore(file, initial) {
  let value = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : initial;
  return {
    get: () => value,
    set(next) {
      writeFileSync(`${file}.tmp`, JSON.stringify(next));
      renameSync(`${file}.tmp`, file);
      value = next;
    },
  };
}
