import { readPrivateFileSync } from './private-fs.js';
import { presentationDeviceAllowed } from './speech/routes.js';
import { canonicalListenHost, isCanonicalLoopbackHost } from './endpoint.js';
import type { ServerOptions } from 'node:https';
export interface DeviceIngressConfig { host: string; port: number; keyFile: string; certFile: string }
export function deviceIngressConfig(env: NodeJS.ProcessEnv): DeviceIngressConfig | undefined {
  if (env.OCTO_DEVICE_TLS_ENABLED !== 'true') return undefined;
  const host = env.OCTO_DEVICE_TLS_HOST;
  const port = env.OCTO_DEVICE_TLS_PORT;
  const keyFile = env.OCTO_DEVICE_TLS_KEY_FILE;
  const certFile = env.OCTO_DEVICE_TLS_CERT_FILE;
  if (!host || !port || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535 || !keyFile || !certFile) throw new Error('设备 TLS 入口配置不完整');
  return { host: canonicalListenHost(host), port: Number(port), keyFile, certFile };
}
export function deviceTlsOptions(config: DeviceIngressConfig, ownerHost: string): ServerOptions {
  if (!isCanonicalLoopbackHost(canonicalListenHost(ownerHost))) throw new Error('启用设备 TLS 时，owner/Agent 监听必须仅绑定 loopback');
  return { key: readPrivateFileSync(config.keyFile), cert: readPrivateFileSync(config.certFile), minVersion: 'TLSv1.2' };
}
export function deviceHttpAllowed(method: string, target: string): boolean {
  const path = target.split('?')[0];
  if(method==='POST'&&path==='/v3/device/personal/input')return true;
  if(method==='POST'&&path==='/v2/sync/received')return true;
  if(method==='GET'&&path==='/v3/device/personal/artifacts')return true;
  if((method==='POST'||method==='PUT')&&path==='/v3/device/personal/media')return true;
  if (method === 'GET' && ['/v2/consumption', '/v2/consumption/glance'].includes(path ?? '')) return true;
  if (method === 'GET' && ['/v2/agent-input/catalog', '/v2/agent-input/queue', '/v2/agent-input/request'].includes(path ?? '')) return true;
  if (method === 'POST' && ['/v2/agent-input/requests', '/v2/agent-input/actions'].includes(path ?? '')) return true;
  if (method === 'GET' && ['/v2/sync/snapshot', '/v2/sync/delta', '/v2/usage', '/v2/source-observations', '/v1/activities', '/v1/quota', '/v1/assistant/status'].includes(path ?? '')) return true;
  if (method === 'GET' && ['/v3/device/personal/catalog','/v3/device/personal/summary'].includes(path ?? '')) return true;
  if (['GET', 'POST', 'DELETE'].includes(method) && path === '/v2/device/push') return true;
  if (method === 'POST' && (path === '/v1/assistant/turns' || path === '/v1/assistant/confirmations')) return true;
  if (presentationDeviceAllowed(method, path ?? '')) return true;
  return method === 'POST' && /^\/v1\/activities\/[0-9a-f-]{36}\/(read|dismiss)$/.test(path ?? '');
}
export function deviceSocketAllowed(type: string): boolean {
  return ['pair.request', 'auth', 'activity.read', 'activity.dismiss', 'ping', 'agent-input.audio.begin', 'audio.chunk', 'audio.end', 'audio.cancel', 'assistant.cancel'].includes(type);
}
