// Panel zum Ausprobieren ohne echten Server: npm run demo → http://localhost:8080
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMinecraft } from '../src/modules/minecraft.js';
import { createPanel } from '../src/server.js';
import { startFakes } from './fakes.js';

const { world, config } = await startFakes({ password: 'demo' });
world.actionDelay = 4000;
const { server } = createPanel({
  dataDir: mkdtempSync(join(tmpdir(), 'panel-demo-')),
  modules: { minecraft: createMinecraft({ ...config, rconPassword: 'demo' }) },
});
server.listen(8080, '127.0.0.1', () => console.log('Demo: http://localhost:8080'));
