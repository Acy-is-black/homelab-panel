import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { UserError } from './errors.js';
import { RIGHTS, upgrade } from './rights.js';

const hashPassword = (password, salt) => promisify(scrypt)(password, Buffer.from(salt, 'hex'), 64, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 });
const sha256 = (text) => createHash('sha256').update(text).digest();

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE = '__Host-session';
const MAX_FAILURES = 5;
const LOCK_MS = 60_000;
const MAX_ACCOUNTS = 20;
const sameName = (a) => (b) => a.toLowerCase() === b.name.toLowerCase();

export function createAuth(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'users.json');
  let users = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  // Bis zum 24.12.2026 gab es nur einen Gast ohne Namen.
  if (users.guest) users = { admin: users.admin, accounts: [{ name: 'Gast', ...users.guest, rights: ['start', 'stop', 'map'] }] };
  if (users.accounts) users.accounts = users.accounts.map((account) => ({ ...account, rights: upgrade(account.rights) }));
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

  function openSession(account) {
    // Ein Konto nimmt nur seinen eigenen Versuch zurück, sonst könnte jemand mit seiner Anmeldung die Sperre umgehen und dein Passwort durchprobieren.
    failures = account ? Math.max(0, failures - 1) : 0;
    if (!account) lockedUntil = 0;
    for (const [key, { expires }] of sessions) if (expires < Date.now()) sessions.delete(key);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, { expires: Date.now() + SESSION_MS, account });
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

  function closeSessions(name) {
    for (const [key, { account }] of sessions) if (account === name) sessions.delete(key);
  }

  const accounts = () => users.accounts ?? [];
  const tokenOf = (req) => req.headers.cookie?.split('; ').find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

  return {
    setupCode,
    needsSetup,
    // null: nicht angemeldet. Ohne "name" ist es der Besitzer, der alles darf.
    who(req) {
      const session = sessions.get(tokenOf(req));
      if (!(session?.expires > Date.now())) return null;
      if (!session.account) return { owner: true };
      const { name, rights } = accounts().find(({ name }) => name === session.account);
      return { owner: false, name, rights };
    },
    accounts: () => accounts().map(({ name, rights }) => ({ name, rights })),

    async setup({ code, password }) {
      if (!needsSetup()) throw new UserError(409, 'Das Panel ist schon eingerichtet.');
      countAttempt();
      if (!timingSafeEqual(sha256(String(code).trim()), sha256(setupCode))) throw new UserError(401, 'Der Einmal-Code stimmt nicht.');
      const admin = await newUser(password);
      if (!needsSetup()) throw new UserError(409, 'Das Panel ist schon eingerichtet.');
      save({ admin });
      return openSession();
    },

    async login({ name = '', password }) {
      if (needsSetup()) throw new UserError(409, 'Das Panel ist noch nicht eingerichtet.');
      countAttempt();
      const typed = String(name).trim(), account = accounts().find(sameName(typed));
      // Auch bei unbekanntem Namen rechnen, sonst verrät die Dauer, welche Konten es gibt.
      const right = await matches(account ?? users.admin, password);
      if (right && !typed) return openSession();
      // Das Konto kann während der Prüfung gelöscht worden sein.
      if (right && account && accounts().some(({ hash }) => hash === account.hash)) return openSession(account.name);
      throw new UserError(401, 'Name oder Passwort stimmt nicht.');
    },

    // Legt ein Konto an oder ändert es. Ohne "password" bleibt das alte, ohne "rights" bleiben die alten Rechte.
    async saveAccount({ name, password, rights, create }) {
      if (typeof name !== 'string' || !/^[\p{L}\d][\p{L}\d ._-]{0,19}$/u.test(name.trim())) throw new UserError(400, 'Der Name braucht 1 bis 20 Buchstaben oder Zahlen.');
      const known = RIGHTS.map(({ id }) => id);
      if (rights !== undefined && !(Array.isArray(rights) && rights.every((id) => known.includes(id)))) throw new UserError(400, 'Dieses Recht gibt es nicht.');
      const secret = create || password !== undefined ? await newUser(password) : {};
      if (secret.hash && await matches(users.admin, password)) throw new UserError(400, 'Nimm ein anderes Passwort als dein eigenes.');
      const old = accounts().find(sameName(name.trim()));
      if (create && old) throw new UserError(409, 'Diesen Namen gibt es schon.');
      if (!create && !old) throw new UserError(404, 'Dieses Konto gibt es nicht mehr.');
      if (create && accounts().length >= MAX_ACCOUNTS) throw new UserError(409, `Mehr als ${MAX_ACCOUNTS} Konten gehen nicht.`);
      const next = { name: name.trim(), rights: [], ...old, ...secret, ...(rights && { rights: known.filter((id) => rights.includes(id)) }) };
      save({ admin: users.admin, accounts: old ? accounts().map((entry) => entry === old ? next : entry) : [...accounts(), next] });
      if (secret.hash) closeSessions(next.name);
      return next.name;
    },

    removeAccount(name) {
      save({ admin: users.admin, accounts: accounts().filter((entry) => entry.name !== name) });
      closeSessions(name);
    },

    logout(req) {
      sessions.delete(tokenOf(req));
      return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
    },
  };
}
