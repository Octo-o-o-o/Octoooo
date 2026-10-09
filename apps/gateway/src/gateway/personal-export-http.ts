import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { PersonalExport } from "../adapters/sqlite/personal-export.js";
import { HttpError, requireText } from "./validation.js";

/** The caller enforces the Owner boundary before entering this handler. */
export async function personalExportHttp(url: URL, context: {
  exporter: PersonalExport | null; request: IncomingMessage; response: ServerResponse;
}): Promise<boolean> {
  if (!context.exporter) throw new HttpError(503, "资料导出服务尚未就绪");
  const format = url.searchParams.get("format");
  if (format !== "json" && format !== "markdown") throw new HttpError(400, "请选择 JSON 或 Markdown 导出");
  const stream = context.exporter.stream(requireText(url.searchParams.get("spaceId"), "spaceId", 200), format);
  const { request, response } = context, controller = new AbortController();
  const abort = () => controller.abort();
  const closed = () => { if (!response.writableFinished) abort(); };
  const deadline = setTimeout(abort, 30 * 60 * 1000).unref();
  request.once("aborted", abort); response.once("close", closed);
  try {
    response.statusCode = 200;
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", `attachment; filename="${stream.fileName}"`);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    await pipeline(Readable.from(stream.body, { objectMode: false, highWaterMark: 16384 }), response,
      { signal: AbortSignal.any([controller.signal, stream.signal]) });
    return true;
  } catch (error) {
    if (response.headersSent || response.destroyed) { response.destroy(); return true; }
    throw error;
  } finally {
    clearTimeout(deadline); request.removeListener("aborted", abort); response.removeListener("close", closed);
    await stream.body.return?.();
  }
}
