import { t } from './i18n.js';

// Verständliche Namen, erkannt am Image. Alles andere heißt wie sein Container.
const KNOWN = {
  adguardhome: ['AdGuard', 'Werbeblocker'],
  'nginx-proxy-manager': ['Nginx Proxy Manager', 'Adressen'],
  vaultwarden: ['Vaultwarden', 'Passwörter'],
  portainer: ['Portainer', 'Docker verwalten'],
  homarr: ['Homarr', 'Startseite'],
  immich: ['Immich', 'Fotos'],
  jellyfin: ['Jellyfin', 'Filme und Serien'],
  nextcloud: ['Nextcloud', 'Dateien'],
  'home-assistant': ['Home Assistant', 'Smart Home'],
  'uptime-kuma': ['Uptime Kuma', 'Überwachung'],
  'minecraft-server': ['Minecraft'],
  'mc-backup': ['Minecraft-Backup'],
  'homelab-panel': ['Dieses Panel'],
  'socket-proxy': ['Verbindung zu Docker'],
};
const title = (name) => name[0].toUpperCase() + name.slice(1);

// Aus Programmen (Docker) und Adressen (Nginx Proxy Manager) eine gemeinsame Liste machen.
// own: die Adresse, unter der das Panel gerade offen ist. Ihr Ziel verrät die IP des Docker-Hosts.
export function mergeApps(programs, addresses, own) {
  const self = addresses.find((a) => a.domains.includes(own));
  const here = self?.target.slice(0, self.target.lastIndexOf(':'));
  const left = new Set(addresses);
  const apps = programs.map((program) => {
    const mine = addresses.filter((a) => {
      const at = a.target.lastIndexOf(':'), host = a.target.slice(0, at);
      return host === program.name || ((!here || host === here) && program.ports.includes(Number(a.target.slice(at + 1))));
    });
    for (const a of mine) left.delete(a);
    const kind = Object.keys(KNOWN).find((key) => program.image.includes(key));
    const [name, role] = KNOWN[kind]?.map(t) ?? [title(program.name)];
    return { key: `p:${program.name}`, name, role, kind, program, addresses: mine };
  });
  const rest = [...left].filter((a) => a !== self).map((a) => ({ key: `a:${a.id}`, name: title(a.domains[0].split('.')[0]), addresses: [a] }));
  const rank = ({ program: p }) => p?.sick ? 0 : p && !p.running ? 1 : 2;
  return {
    // Was sich hier nicht bedienen lässt (Minecraft, das Panel selbst), nur bei Problemen zeigen.
    apps: [...apps.filter((a) => a.program.can.length || a.program.sick), ...rest].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de')),
    hidden: apps.filter((a) => !a.program.can.length && !a.program.sick).map((a) => a.name),
  };
}
