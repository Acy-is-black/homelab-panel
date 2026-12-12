// Panel zum Ausprobieren ohne echten Server: npm run demo → http://localhost:8080
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHome } from '../src/modules/home.js';
import { createMinecraft } from '../src/modules/minecraft.js';
import { createPanel } from '../src/server.js';
import { startFakes } from './fakes.js';
import { startHomeFakes } from './home-fakes.js';

// Uhrzeit wie auf dem echten Server, auch wenn der PC anders eingestellt ist.
process.env.TZ = 'Europe/Berlin';
const { world, config } = await startFakes({ password: 'demo', radius: 40 });
world.actionDelay = 4000;
writeFileSync(join(config.dataDir, 'logs', 'latest.log'), Array.from({ length: 300 }, (_, i) => `[12:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}] [Server thread/${i % 40 ? 'INFO' : 'WARN'}]: ${i % 40 ? `${i % 3 ? 'Steve' : 'Alex_01'} moved ${i}` : "Can't keep up!"}`).join('\n'));
const dataDir = mkdtempSync(join(tmpdir(), 'panel-demo-'));
const { server } = createPanel({
  dataDir,
  modules: {
    minecraft: createMinecraft({ ...config, rconPassword: 'demo', stateDir: dataDir }),
    home: createHome({ dataDir, ...(await startHomeFakes()).config }),
  },
});
server.listen(8080, '127.0.0.1', () => console.log('Demo: http://localhost:8080'));
