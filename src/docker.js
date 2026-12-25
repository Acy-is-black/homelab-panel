import { request } from 'node:http';
import { json } from 'node:stream/consumers';

// Spricht nur mit dem Socket-Proxy, nie direkt mit dem Docker-Socket.
export function createDocker(baseUrl, container) {
  const call = (method, path, signal) => new Promise((resolve, reject) => {
    const req = request(new URL(`/containers/${container}/${path}`, baseUrl), { method, signal }, (res) => {
      // 304 = Container ist schon im gewünschten Zustand
      if (res.statusCode < 400) return resolve(res);
      res.resume();
      reject(new Error(`Docker antwortet mit ${res.statusCode} auf ${method} ${path}`));
    });
    req.on('error', reject);
    req.end();
  });

  return {
    inspect: async () => json(await call('GET', 'json', AbortSignal.timeout(5000))),

    async stats() {
      const s = await json(await call('GET', 'stats?stream=false', AbortSignal.timeout(5000)));
      const cpu = s.cpu_stats.cpu_usage.total_usage - s.precpu_stats.cpu_usage.total_usage;
      const system = s.cpu_stats.system_cpu_usage - s.precpu_stats.system_cpu_usage;
      return {
        // Anteil an allen Kernen zusammen, also nie über 100 %
        cpuPercent: system > 0 ? (cpu / system) * 100 : 0,
        memory: s.memory_stats.usage - (s.memory_stats.stats?.inactive_file ?? 0),
        memoryLimit: s.memory_stats.limit,
      };
    },

    // shortcut: nur für Container mit "tty: true", sonst schickt Docker Binär-Header mit. Dann Header hier entfernen.
    logs: (signal, range = 'tail=1000') => call('GET', `logs?follow=1&stdout=1&stderr=1&${range}`, signal),

    // Ohne Zeitangabe gilt stop_grace_period aus dem Minecraft-Stack.
    action: async (name) => { (await call('POST', name)).resume(); },
  };
}
