import {type McpServer, ProtocolError} from '@modelcontextprotocol/server';
import {z} from 'zod';
import type {PersonalProductBridge} from '../adapters/sqlite/personal-product-bridge.js';
import type {McpAuthHandle, McpIdentityPort} from '../modules/shared/mcp-identity.js';
const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/);
const meta = z.record(z.string(), z.unknown()).optional();
const text = (value: unknown) => ({content: [{type: 'text' as const, text: JSON.stringify(value)}]});
export function registerProductMcp(server: McpServer, bridge: PersonalProductBridge, identity: McpIdentityPort, handle: McpAuthHandle, signal: AbortSignal, tickets: string[]) {
  server.registerTool('anyvia_take_question', {
    description: 'Take exactly one Owner-authorized question by requestId. Never searches other requests. Lost responses are not replayed. Return the answer using anyvia_report_answer and the returned resultNonce.',
    inputSchema: z.object({spaceId: identifier, requestId: identifier}).strict(),
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  }, input => {try {signal.throwIfAborted(); const result = bridge.take(handle, input); tickets.push(result.ticket); return text(result.payload);} catch {return {...text('请求不可用；请在 Anyvia 核对，勿重发。'), isError: true};}});
  server.registerTool('anyvia_report_answer', {
    description: 'Report an answer for the exact claimed question. Requires product:respond consent and its resultNonce. Stores inert text only; cannot execute tools, approve actions, alter memory, or attest business completion.',
    inputSchema: z.object({spaceId: identifier, requestId: identifier, resultNonce: z.string().max(64), text: z.string().min(1).max(16000), outcome: z.enum(['answered', 'failed'])}).strict(),
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
  }, input => {try {signal.throwIfAborted(); return text(bridge.report(handle, input));} catch {return {...text('回答权限或请求已变化；未改变任务完成或预算。'), isError: true};}});
  // Events is a draft extension; custom request handlers use the SDK's validated extension surface.
  server.server.registerCapabilities({events: {}} as Parameters<typeof server.server.registerCapabilities>[0]);
  server.server.setRequestHandler('events/list', {params: z.object({_meta: meta, cursor: z.null().optional()}).strict()}, () => {
    identity.assertScope(handle, 'events:subscribe'); signal.throwIfAborted();
    return {events: [{name: 'anyvia.question.created', description: 'A question explicitly queued by the Anyvia owner for this route. Subscribe only to the route the owner selected.', delivery: ['webhook'],
      inputSchema: {type: 'object', properties: {spaceId: {type: 'string'}, routeId: {type: 'string'}}, required: ['spaceId', 'routeId'], additionalProperties: false},
      payloadSchema: {type: 'object', properties: {spaceId: {type: 'string'}, routeId: {type: 'string'}, requestId: {type: 'string'}}, required: ['spaceId', 'routeId', 'requestId'], additionalProperties: false}}]};
  });
  server.server.setRequestHandler('events/subscribe', {params: z.object({_meta: meta, name: z.literal('anyvia.question.created'), arguments: z.object({spaceId: identifier, routeId: identifier}).strict(), delivery: z.object({mode: z.literal('webhook'), url: z.string().max(2048), secret: z.string().max(128)}).strict(), cursor: z.null().optional(), ttlMs: z.number().int().positive().nullable().optional()}).strict()}, async input => {
    try {signal.throwIfAborted(); return await bridge.subscribe(handle, {name:input.name,arguments:input.arguments,delivery:input.delivery,...(input.cursor===undefined?{}:{cursor:input.cursor}),...(input.ttlMs===undefined?{}:{ttlMs:input.ttlMs})}, signal);} catch {throw new ProtocolError(-32015, 'Callback endpoint or subscription authorization unavailable', {reason: 'challenge_failed'});}
  });
  server.server.setRequestHandler('events/unsubscribe', {params: z.object({_meta: meta, name: z.literal('anyvia.question.created'), arguments: z.object({spaceId: identifier, routeId: identifier}).strict(), delivery: z.object({mode: z.literal('webhook'), url: z.string().max(2048)}).strict()}).strict()}, input => {signal.throwIfAborted(); return bridge.unsubscribeEvent(handle, input);});
}
