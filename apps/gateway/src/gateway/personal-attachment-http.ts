import { parsePersonalWriteBoundary } from "./personal-write-boundary-http.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { PersonalAttachments } from "../adapters/sqlite/personal-attachments.js";
import { assertOnlyKeys, HttpError, requireObject, requireText } from "./validation.js";

/** Called only after the personal Owner boundary has authenticated the request. */
export async function personalAttachmentHttp(method: string, url: URL, context: {
  attachments: PersonalAttachments | null;
  request: IncomingMessage;
  response: ServerResponse;
  readJson(): Promise<unknown>;
  reply(status: number, body: unknown): void;
}): Promise<boolean> {
  const service = context.attachments;
  if (!service) throw new HttpError(503, "附件服务尚未就绪");
  const path = url.pathname.split("/").at(-1);
  if (path === "attachment-links" && method === "POST") {
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["action", "spaceId", "id", "revision", "recordId", "recordRevision", "expected"]);
    if (body.action !== "link" && body.action !== "unlink") throw new HttpError(400, "未知附件关联操作");
    const spaceId = requireText(body.spaceId, "spaceId", 200), id = requireText(body.id, "id", 200);
    const recordId = requireText(body.recordId, "recordId", 200);
    for (const key of ["revision", "recordRevision"] as const) {
      if (!Number.isSafeInteger(body[key]) || (body[key] as number) < 1) throw new HttpError(400, `${key} 无效`);
    }
    service[body.action === "link" ? "linkOwner" : "unlinkOwner"](spaceId, id, body.revision as number, recordId, body.recordRevision as number, parsePersonalWriteBoundary(body.expected));
    context.reply(200, service.getLinks(spaceId, id, body.revision as number));
    return true;
  }
  if (path === "attachments" && method === "POST") {
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["spaceId", "fileName", "mimeType", "byteLength", "uploadId", "expected"]);
    context.reply(201, service.prepareOwnerUpload({ spaceId: requireText(body.spaceId, "spaceId", 200), fileName: requireText(body.fileName, "fileName", 255),
      mimeType: requireText(body.mimeType, "mimeType", 200), byteLength: body.byteLength as number, uploadId: requireText(body.uploadId, "uploadId", 200) }, parsePersonalWriteBoundary(body.expected)));
    return true;
  }
  if (path === "attachment-actions") {
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["action", "spaceId", "id", "revision", "expected"]);
    if (body.action !== "delete") throw new HttpError(400, "未知附件操作");
    context.reply(200, await service.deleteOwner(requireText(body.spaceId, "spaceId", 200), requireText(body.id, "id", 200), body.revision as number, parsePersonalWriteBoundary(body.expected)));
    return true;
  }
  const spaceId = requireText(url.searchParams.get("spaceId"), "spaceId", 200);
  if (path === "attachments") {
    const limit = url.searchParams.get("limit") ?? "20";
    if (!/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50) throw new HttpError(400, "limit 无效");
    context.reply(200, service.list(spaceId, Number(limit), url.searchParams.get("cursor") ?? undefined));
    return true;
  }
  const id = requireText(url.searchParams.get("id"), "id", 200), revision = url.searchParams.get("revision") ?? "";
  if (!/^[1-9][0-9]{0,15}$/.test(revision) || !Number.isSafeInteger(Number(revision))) throw new HttpError(400, "revision 无效");
  if (path === "attachment-links") {
    const limit = url.searchParams.get("limit") ?? "20";
    if (!/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50) throw new HttpError(400, "limit 无效");
    context.reply(200, service.getLinks(spaceId, id, Number(revision), Number(limit), url.searchParams.get("cursor") ?? undefined));
    return true;
  }
  const { request, response } = context, controller = new AbortController();
  const abort = () => { controller.abort(); };
  const deadline = setTimeout(abort, 30 * 60 * 1000).unref();
  const closed = () => { if (!response.writableFinished) abort(); };
  request.once("aborted", abort); response.once("close", closed);
  try {
    if (method === "PUT") {
      if (request.headers["content-type"] !== "application/octet-stream" || (request.headers["content-encoding"] && request.headers["content-encoding"] !== "identity")) throw new HttpError(415, "附件上传需为未压缩的原始文件流");
      // Preserve the response channel when the service cancels its iterator.
      // Incomplete rejected uploads are explicitly closed after the error reply.
      const header = request.headers["x-anyvia-personal-boundary"];
      if(typeof header!=="string"||header.length>1024)throw new HttpError(400,"缺少原始附件上传边界");
      let value:unknown;try{value=JSON.parse(header);}catch{throw new HttpError(400,"附件上传边界无效");}
      const expected=parsePersonalWriteBoundary(value);
      context.reply(200, await service.uploadOwner(spaceId, id, Number(revision), request.iterator({ destroyOnReturn: false }), expected, controller.signal));
    } else {
      const download = service.download(spaceId, id, Number(revision));
      response.statusCode = 200;
      response.setHeader("Content-Type", "application/octet-stream");
      response.setHeader("Content-Length", download.info.byteLength);
      response.setHeader("Content-Disposition", `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(download.info.fileName).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`);
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
      // The service authenticates a bounded chunk before it is made available here.
      await pipeline(Readable.from(download.body, { objectMode: false }), response,
        { signal: AbortSignal.any([controller.signal, download.signal]) });
    }
    return true;
  } catch (error) {
    if (response.headersSent || response.destroyed) { response.destroy(); return true; }
    if (method === "PUT" && !request.readableEnded) {
      // Connection: close makes Node destroySoon at response finish, racing
      // a client's next upload chunk and hiding the HTTP rejection on Windows.
      // Discard without accumulating chunks for a bounded time, allowing the error response to finish;
      // a peer which never finishes cannot retain a socket indefinitely.
      const cleanup = () => { clearTimeout(drainDeadline); request.removeListener("end", cleanup); request.removeListener("close", cleanup); };
      const drainDeadline = setTimeout(() => { cleanup(); request.destroy(); }, 2000).unref();
      request.once("end", cleanup); request.once("close", cleanup);
      request.resume();
    }
    throw error;
  } finally { clearTimeout(deadline); request.removeListener("aborted", abort); response.removeListener("close", closed); }
}
