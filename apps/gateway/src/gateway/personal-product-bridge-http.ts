import type {ProductBridgeOwnerPort} from '../modules/shared/product-bridge-port.js';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import {assertOnlyKeys, requireText, HttpError} from './validation.js';
export async function productBridgeAction(bridge: ProductBridgeOwnerPort | null, body: Record<string, unknown>, expected: PersonalWriteBoundary, signal: AbortSignal) {
  if (!bridge) throw new HttpError(503, '产品问答尚未配置');
  const spaceId = requireText(body.spaceId, 'spaceId', 128);
  if (body.action === 'bridge-list') {assertOnlyKeys(body, ['action', 'spaceId', 'expected']); return bridge.list(spaceId, expected);}
  const id = requireText(body.id, 'id', 100);
  if (body.action === 'bridge-configure') {
    assertOnlyKeys(body, ['action', 'spaceId', 'id', 'connectionId', 'target', 'url', 'key', 'expected']);
    return bridge.configure({id, spaceId, connectionId: requireText(body.connectionId, 'connectionId', 100), target: requireText(body.target, 'target', 200),
      ...(body.url === undefined ? {} : {url: requireText(body.url, 'url', 2048)}), ...(body.key === undefined ? {} : {key: requireText(body.key, 'key', 4096)})}, expected);
  }
  if (body.action === 'bridge-ask') {
    assertOnlyKeys(body, ['action', 'spaceId', 'id', 'routeId', 'question', 'expiresAt', 'expected']);
    if (!Number.isSafeInteger(body.expiresAt)) throw new HttpError(400, '请求截止时间无效');
    return bridge.ask({id, spaceId, routeId: requireText(body.routeId, 'routeId', 100), question: requireText(body.question, 'question', 12000), expiresAt: body.expiresAt as number}, expected, signal);
  }
  assertOnlyKeys(body, ['action', 'spaceId', 'id', 'expected']);
  if (body.action === 'bridge-read') return bridge.inspect(spaceId, id, expected);
  if (body.action === 'bridge-stop') return bridge.stop(spaceId, id, expected);
  if (body.action === 'bridge-disable-route') return bridge.disableRoute(spaceId, id, expected);
  throw new HttpError(400, '产品问答操作无效');
}
