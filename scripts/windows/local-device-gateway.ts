import { Gateway } from '../../apps/gateway/src/gateway.js';
import { loadConfig } from '../../apps/gateway/src/config.js';
import { applyRuntimeEnv } from '../../apps/gateway/src/runtime-env.js';
import type { Server } from 'node:https';
const envFile = applyRuntimeEnv();
const gateway = new Gateway(loadConfig(process.env, process.cwd(), { envFile }));
const server = (gateway as unknown as { deviceServer?: Server }).deviceServer;
// Preserve the existing C3 deployment's bounded TLS record size.
server?.on('secureConnection', socket => {
  if (!socket.setMaxSendFragment(4096)) throw new Error('Device TLS fragment setup failed');
});
console.log(JSON.stringify({event: 'gateway.started', ...await gateway.start()}));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void gateway.stop().then(() => process.exit(0)); });
