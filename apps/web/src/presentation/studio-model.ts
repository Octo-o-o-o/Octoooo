import { createRequestId } from "@anyvia/client";
import { t } from "../shared/i18n.js";
import { AVATAR_TIER_LIMITS, type AvatarTier } from "@anyvia/contracts/resources";
import { readStoredZip, storeZip, type ZipFile } from "./zip.js";
export const POSES = ["idle", "breathe", "blink", "mouth_closed", "mouth_half", "mouth_open"] as const;
export type Pose = typeof POSES[number];
export type Point = [number, number];
export interface StudioModel { images: Partial<Record<Pose, ImageBitmap>>; tier: AvatarTier; anchors: { eyes: Point; mouth: Point }; pan: { x: number; y: number }; cropLocked: boolean }
export const emptyStudio = (): StudioModel => ({ images: {}, tier: "phone", anchors: { eyes: [.5, .4], mouth: [.5, .72] }, pan: { x: 0, y: 0 }, cropLocked: false });
export function closeStudio(model: StudioModel): void { for (const image of new Set(Object.values(model.images))) image.close(); }
function dimensions(bytes: ArrayBuffer): { w: number; h: number } {
  const b = new Uint8Array(bytes), v = new DataView(bytes), tag = (offset: number) => new TextDecoder().decode(b.subarray(offset, offset + 4));
  if (b.length >= 33 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && v.getUint32(8) === 13 && tag(12) === "IHDR") return { w: v.getUint32(16), h: v.getUint32(20) };
  if (b.length >= 30 && tag(0) === "RIFF" && tag(8) === "WEBP") {
    if (tag(12) === "VP8X") return { w: 1 + b[24]! + (b[25]! << 8) + (b[26]! << 16), h: 1 + b[27]! + (b[28]! << 8) + (b[29]! << 16) };
    if (tag(12) === "VP8 " && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (tag(12) === "VP8L" && b[20] === 0x2f) return { w: 1 + ((b[22]! & 0x3f) << 8 | b[21]!), h: 1 + ((b[24]! & 15) << 10 | b[23]! << 2 | b[22]! >> 6) };
  }
  throw Error(t("presentation.studio_model.message001"));
}
export async function loadStudioImage(file: Blob): Promise<ImageBitmap> {
  if (file.size > 16 * 1024 * 1024) throw Error(t("presentation.studio_model.message002"));
  const size = dimensions(await file.slice(0, 64).arrayBuffer());
  if (size.w < 1 || size.h < 1 || size.w > 8192 || size.h > 8192 || size.w * size.h > 16 * 1024 * 1024) throw Error(t("presentation.studio_model.message003"));
  const image = await createImageBitmap(file);
  if (image.width !== size.w || image.height !== size.h) { image.close(); throw Error(t("presentation.studio_model.message004")); } return image;
}
export function drawStudio(canvas: HTMLCanvasElement, model: StudioModel, pose: Pose, anchors = true): void {
  const edge = model.tier === "mcu" ? 256 : 512; canvas.width = edge; canvas.height = edge;
  const context = canvas.getContext("2d"); if (!context) throw Error(t("presentation.studio_model.message005"));
  context.clearRect(0, 0, edge, edge); const image = model.images[pose] ?? model.images.idle;
  if (image) { const scale = Math.max(edge / image.width, edge / image.height), w = image.width * scale, h = image.height * scale;
    context.drawImage(image, (edge - w) / 2 + model.pan.x, (edge - h) / 2 + model.pan.y, w, h);
    if (anchors) { context.fillStyle = "#6ea8fe"; context.fillRect(model.anchors.eyes[0] * edge - 3, model.anchors.eyes[1] * edge - 3, 6, 6); context.fillStyle = "#d9a13f"; context.fillRect(model.anchors.mouth[0] * edge - 4, model.anchors.mouth[1] * edge - 2, 8, 4); }
  }
  canvas.dataset.pose = pose; canvas.dataset.panX = String(model.pan.x); canvas.dataset.panY = String(model.pan.y);
}
async function png(canvas: HTMLCanvasElement): Promise<Uint8Array<ArrayBuffer>> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png")); if (!blob) throw Error(t("presentation.studio_model.message006")); return new Uint8Array(await blob.arrayBuffer());
}
export async function buildStudioPack(model: StudioModel): Promise<Uint8Array<ArrayBuffer>> {
  if (!model.images.idle) throw Error(t("presentation.studio_model.message007"));
  const files: ZipFile[] = [], states: Record<string, string> = {}, canvas = document.createElement("canvas"); let pixels = 0;
  for (const pose of POSES) {
    if (pose === "breathe") { states.breathe = "poster.png"; continue; }
    states[pose] = ""; if (!model.images[pose]) continue;
    const name = pose === "idle" ? "poster.png" : `${pose}.png`; drawStudio(canvas, model, pose, false); pixels += canvas.width * canvas.height;
    states[pose] = name; files.push({ name, data: await png(canvas) });
  }
  if (pixels > AVATAR_TIER_LIMITS[model.tier].pixels) throw Error(t("presentation.studio_model.message008"));
  const manifest = { schema: "sprite-v1", id: createRequestId().replaceAll("-", ""), version: 1, tier: model.tier, poster: "poster.png", states, anchors: model.anchors, license: "user-owned" };
  files.unshift({ name: "avatar.json", data: new TextEncoder().encode(JSON.stringify(manifest)) }); return storeZip(files);
}
export async function exportStudioProject(model: StudioModel): Promise<Uint8Array<ArrayBuffer>> {
  if (model.cropLocked) throw Error(t("presentation.studio_model.message009"));
  if (!model.images.idle) throw Error(t("presentation.studio_model.message010"));
  const sources: Record<string, string> = {}, files: ZipFile[] = [];
  for (const pose of POSES) { const image = model.images[pose]; if (!image) continue; const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height; canvas.getContext("2d")!.drawImage(image, 0, 0); const name = `source-${pose}.png`; sources[pose] = name; files.push({ name, data: await png(canvas) }); }
  files.unshift({ name: "project.json", data: new TextEncoder().encode(JSON.stringify({ schema: "sprite-project-v1", tier: model.tier, anchors: model.anchors, pan: model.pan, sources })) }); return storeZip(files);
}
export async function importStudio(file: Blob): Promise<StudioModel> {
  if (file.size > 16 * 1024 * 1024) throw Error(t("presentation.studio_model.message011"));
  const files = readStoredZip(new Uint8Array(await file.arrayBuffer())), project = files.find(file => file.name === "project.json"), source = project ?? files.find(file => file.name === "avatar.json"); if (!source) throw Error(t("presentation.studio_model.message012"));
  const value = JSON.parse(new TextDecoder().decode(source.data)) as Record<string, unknown>;
  if (value.schema !== (project ? "sprite-project-v1" : "sprite-v1") || typeof value.tier !== "string" || !Object.hasOwn(AVATAR_TIER_LIMITS, value.tier)) throw Error(t("presentation.studio_model.message013"));
  const model = emptyStudio(); model.tier = value.tier as AvatarTier; model.cropLocked = !project;
  const anchors = value.anchors as { eyes?: unknown; mouth?: unknown } | undefined;
  for (const key of ["eyes", "mouth"] as const) { const point = anchors?.[key]; if (!Array.isArray(point) || point.length !== 2 || !point.every(n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1)) throw Error(t("presentation.studio_model.message014")); model.anchors[key] = point as Point; }
  if (project) { const pan = value.pan as { x?: unknown; y?: unknown }; if (!pan || typeof pan.x !== "number" || typeof pan.y !== "number" || !Number.isFinite(pan.x) || !Number.isFinite(pan.y) || Math.abs(pan.x) > 8192 || Math.abs(pan.y) > 8192) throw Error(t("presentation.studio_model.message015")); model.pan = { x: pan.x, y: pan.y }; }
  try {
    let pixels = 0;
    for (const pose of POSES) {
      const mapping = (project ? value.sources : value.states) as Record<string, unknown> | undefined;
      const entry = mapping?.[pose], name = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (entry as { asset?: unknown }).asset : undefined;
      const item = files.find(file => file.name === name); if (!item) continue;
      const image = await loadStudioImage(new Blob([item.data], { type: "image/png" })); pixels += image.width * image.height;
      if (pixels > 32 * 1024 * 1024) { image.close(); throw Error(t("presentation.studio_model.message016")); } model.images[pose] = image;
    }
    if (!model.images.idle) throw Error(t("presentation.studio_model.message017")); return model;
  } catch (error) { closeStudio(model); throw error; }
}
