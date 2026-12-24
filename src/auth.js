import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { UserError } from './errors.js';

const hashPassword = (password, salt) => promisify(scrypt)(password, Buffer.from(salt, 'hex'), 64, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 });
const sha256 = (text) => createHash('sha256').update(text).digest();

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE = '__Host-session';
const MAX_FAILURES = 5;
const LOCK_MS = 60_000;

export function createAuth(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'users.json');
  let users = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const setupCode = randomBytes(6).toString('hex');
  // shortcut: Sitzungen nur im Speicher, nach einem Panel-Neustart neu anmelden. In eine Datei legen, falls das stört.
  const sessions = new Map();
  let failures = 0;
  let lockedUntil = 0;

  const needsSetup = () => Object.keys(users).length === 0;
  if (needsSetup()) console.log(`\n=== Einrichtung: Dein Einmal-Code lautet  ${setupCode}  ===\n`);

  // shortcut: Sperre gilt für alle gemeinsam, weil hinter dem Reverse Proxy alle dieselbe IP haben. Bei mehreren Nutzern pro Konto zählen.
  function countAttempt() {
    if (Date.now() < lockedUntil) throw new UserError(429, 'Zu viele Versuche. Bitte eine Minute warten.');
    // Vor der Prüfung zählen, sonst umgehen parallele Anfragen die Sperre.
    if (++failures >= MAX_FAILURES) {
      failures = 0;
      lockedUntil = Date.now() + LOCK_MS;
    }
  }

  function openSession(guest = false) {
    // Ein Gast nimmt nur seinen eigenen Versuch zurück, sonst könnte er mit seiner Anmeldung die Sperre umgehen und dein Passwort durchprobieren.
    failures = guest ? Math.max(0, failures - 1) : 0;
    if (!guest) lockedUntil = 0;
    for (const [key, { expires }] of sessions) if (expires < Date.now()) sessions.delete(key);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, { expires: Date.now() + SESSION_MS, guest });
    return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_MS / 1000}`;
  }

  function save(next) {
    writeFileSync(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    users = next;
  }

  async function newUser(password) {
    if (typeof password !== 'string' || password.length < 12) throw new UserError(400, 'Das Passwort braucht mindestens 12 Zeichen.');
    const salt = randomBytes(16).toString('hex');
    return { salt, hash: (await hashPassword(password, salt)).toString('hex') };
  }

  const matches = async ({ salt, hash }, password) => timingSafeEqual(await hashPassword(String(password), salt), Buffer.from(hash, 'hex'));

  const tokenOf = (req) => req.headers.cookie?.split('; ').find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

  return {
    setupCode,
    needsSetup,
    isLoggedIn: (req) => (sessions.get(tokenOf(req))?.expires ?? 0) > Date.now(),
    isGuest: (req) => sessions.get(tokenOf(req))?.guest === true,
    guest: () => ({ enabled: Boolean(users.guest) }),

    async setup({ code, password }) {
      if (!needsSetup()) throw new UserError(409, 'Das Panel ist schon eingerichtet.');
      countAttempt();
      if (!timingSafeEqual(sha256(String(code).trim()), sha256(setupCode))) throw new UserError(401, 'Der Einmal-Code stimmt nicht.');
      const admin = await newUser(password);
      if (!needsSetup()) throw new UserError(409, 'Das Panel ist schon eingerichtet.');
      save({ admin });
      return openSession();
    },

    async login({ password }) {
      if (needsSetup()) throw new UserError(409, 'Das Panel ist noch nicht eingerichtet.');
      countAttempt();
      if (await matches(users.admin, password)) return openSession();
      const { guest } = users;
      // Der Zugang kann während der Prüfung beendet worden sein.
      if (guest && await matches(guest, password) && guest === users.guest) return openSession(true);
      throw new UserError(401, 'Das Passwort stimmt nicht.');
    },

    // password: null beendet den Gast-Zugang. Wer als Gast angemeldet ist, fliegt in beiden Fällen raus.
    async setGuest({ password }) {
      const guest = password === null ? undefined : await newUser(password);
      if (guest && await matches(users.admin, password)) throw new UserError(400, 'Nimm für Gäste ein anderes Passwort als dein eigenes.');
      save({ admin: users.admin, guest });
      for (const [key, session] of sessions) if (session.guest) sessions.delete(key);
      return { enabled: Boolean(guest) };
    },

    logout(req) {
      sessions.delete(tokenOf(req));
      return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
    },
  };
}
