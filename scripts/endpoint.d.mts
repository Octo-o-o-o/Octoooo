export const DEFAULT_LISTEN_HOST: string;
export const DEFAULT_LISTEN_PORT: string;

export function canonicalListenHost(host: string): string;
export function isCanonicalLoopbackHost(host: string): boolean;
export function listenUrl(host: string, port: string): string;
export function isCanonicalHttpOrigin(urlValue: string): boolean;
export function urlMatchesListen(urlValue: string, host: string, port: string): boolean;
export function listenPartsFromUrl(
  urlValue: string,
): { host: string; port: string } | null;
export function parsePersistentPort(value: string, label?: string): number;
export function assertListenHost(host: string, allowRemote?: boolean): void;
export function effectiveListenHost(env: NodeJS.ProcessEnv): string;
export function effectiveListenPort(env: NodeJS.ProcessEnv): number;
export function gatewayOrigin(env: NodeJS.ProcessEnv): string;
export function gatewayWebSocketUrl(env: NodeJS.ProcessEnv): string;
export function gatewayEventsUrl(env: NodeJS.ProcessEnv): string;
