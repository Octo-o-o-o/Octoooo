import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import type { AvatarTier } from "@anyvia/contracts/resources";
import type { OwnerClient } from "./client.js";
import { decodeManagement } from "./management.js";
import { POSES, emptyStudio, closeStudio, loadStudioImage, drawStudio, buildStudioPack, exportStudioProject, importStudio, type Pose, type StudioModel } from "../presentation/studio-model.js";
const labels: Record<Pose, string> = { idle: t("owner.studio.message001"), breathe: t("owner.studio.message002"), blink: t("owner.studio.message003"), mouth_closed: t("owner.studio.message004"), mouth_half: t("owner.studio.message005"), mouth_open: t("owner.studio.message006") };
export function AvatarStudio({ client }: { client: OwnerClient }) {
  const model = useRef(emptyStudio()), canvas = useRef<HTMLCanvasElement>(null), epoch = useRef(0), flight = useRef(false);
  const [revision, setRevision] = useState(0), [pose, setPose] = useState<Pose>("idle"), [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(""), [published, setPublished] = useState(false), [target, setTarget] = useState("");
  const [devices, setDevices] = useState<ReturnType<typeof decodeManagement>["devices"]>([]);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  useEffect(() => { let live = true; void client.request("/v2/owner/management").then(value => { if (live) setDevices(decodeManagement(value).devices.filter(device => device.revoked_at === null)); }).catch(error => { if (live) setNotice(String(error)); }); return () => { live = false; epoch.current++; closeStudio(model.current); }; }, [client]);
  useEffect(() => { if (canvas.current) drawStudio(canvas.current, model.current, pose); }, [pose, revision]);
  function changed() { setSaved(""); setPublished(false); setRevision(value => value + 1); }
  async function run(operation: (generation: number) => Promise<void>) {
    if (flight.current) return; flight.current = true; setBusy(true); setNotice(""); const generation = epoch.current;
    try { await operation(generation); } catch (error) { if (generation === epoch.current) setNotice(error instanceof Error ? error.message : t("owner.studio.message007")); }
    finally { if (generation === epoch.current) { flight.current = false; setBusy(false); } }
  }
  async function assign(state: Pose, file: File | undefined, generation: number) {
    if (!file) return; const image = await loadStudioImage(file);
    if (generation !== epoch.current) { image.close(); return; }
    const pixels = Object.entries(model.current.images).filter(([key]) => key !== state).reduce((sum, [, bitmap]) => sum + bitmap.width * bitmap.height, image.width * image.height);
    if (pixels > 32 * 1024 * 1024) { image.close(); throw Error(t("owner.studio.message008")); }
    model.current.images[state]?.close(); model.current.images[state] = image;
    if (state === "idle") model.current.cropLocked = false;
    changed(); setPose(state);
  }
  function download(bytes: Uint8Array<ArrayBuffer>, name: string) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" })), link = document.createElement("a"); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function save(generation: number) {
    const bytes = await buildStudioPack(model.current); if (generation !== epoch.current) return;
    const value = await client.request<{ id: string; staged: boolean; version: number }>("/v2/owner/presentation/avatars", { method: "POST", body: bytes, signal: AbortSignal.timeout(30000) });
    if (generation !== epoch.current) return;
    if (!value || !/^[a-f0-9]{32}$/.test(value.id) || value.staged !== true || !Number.isSafeInteger(value.version)) throw Error(t("owner.studio.message009"));
    setSaved(value.id); setPublished(false); setNotice(t("owner.studio.message010"));
  }
  async function publish(generation: number) {
    const value = await client.request<{ id: string; version: number }>("/v2/owner/presentation/avatars/publish", { method: "POST", body: JSON.stringify({ id: saved }) });
    if (generation !== epoch.current) return;
    if (!value || value.id !== saved || !Number.isSafeInteger(value.version)) throw Error(t("owner.studio.message011"));
    setPublished(true); setNotice(t("owner.studio.message012"));
  }
  async function grant(generation: number) {
    await client.request(`/v2/owner/presentation/avatars/${saved}/grants`, { method: "POST", body: JSON.stringify({ device_id: target }) });
    if (generation === epoch.current) setNotice(t("owner.studio.message013"));
  }
  async function restore(file: File | undefined, generation: number) {
    if (!file) return; const next = await importStudio(file);
    if (generation !== epoch.current) { closeStudio(next); return; }
    closeStudio(model.current); model.current = next; changed(); setPose("idle");
    setNotice(next.cropLocked ? t("owner.studio.message014") : t("owner.studio.message015"));
  }
  function adjust(update: (value: StudioModel) => void) { if (busy) return; update(model.current); changed(); }
  return <section><h1>{t("owner.studio.message016")}</h1><p>{t("owner.studio.message017")}</p>
    <fieldset className="studio-workspace" disabled={busy}><legend>{t("owner.studio.message018")}</legend>
      {(["idle", "blink", "mouth_closed", "mouth_half", "mouth_open"] as const).map(state => <label key={state}>{state === "idle" ? t("owner.studio.message019") : t("owner.studio.message020", { p0: labels[state] })}<input aria-label={state === "idle" ? t("owner.studio.message021") : t("owner.studio.message022", { p0: labels[state] })} type="file" accept="image/png,image/webp" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void run(generation => assign(state, file, generation)); }} /></label>)}
      <label>{t("owner.studio.message023")}<select aria-label={t("owner.studio.message024")} value={model.current.tier} onChange={event => adjust(model => { model.tier = event.target.value as AvatarTier; })}><option value="phone">{t("owner.studio.message025")}</option><option value="rich">{t("owner.studio.message026")}</option><option value="linuxfb">LinuxFB 512</option><option value="mcu">MCU</option></select></label>
      <canvas role="img" ref={canvas} className="studio-canvas" aria-label={t("owner.studio.message027")} onPointerDown={event => { if (busy || model.current.cropLocked) return; const rect = event.currentTarget.getBoundingClientRect(); drag.current = { x: event.clientX, y: event.clientY, px: model.current.pan.x, py: model.current.pan.y }; if (rect.width) event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => { if (!drag.current || busy) return; const scale = event.currentTarget.width / event.currentTarget.getBoundingClientRect().width; const current = drag.current; adjust(model => { model.pan = { x: Math.max(-8192, Math.min(8192, current.px + (event.clientX - current.x) * scale)), y: Math.max(-8192, Math.min(8192, current.py + (event.clientY - current.y) * scale)) }; }); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      <div className="action-row" aria-label={t("owner.studio.message028")}>{POSES.map(state => <button type="button" className="btn" key={state} aria-pressed={pose === state} onClick={() => setPose(state)}>{labels[state]}</button>)}</div>
      {model.current.cropLocked ? <p>{t("owner.studio.message029")}</p> : null}
      {(["x", "y"] as const).map(axis => <label key={axis}>{t("owner.studio.message030")}{axis === "x" ? t("owner.studio.message031") : t("owner.studio.message032")}<input aria-label={t("owner.studio.message035", { p0: axis === "x" ? t("owner.studio.message033") : t("owner.studio.message034") })} type="range" min="-512" max="512" value={model.current.pan[axis]} disabled={model.current.cropLocked} onChange={event => adjust(model => { model.pan[axis] = Number(event.target.value); })} /></label>)}
      {(["eyes", "mouth"] as const).map(key => <label key={key}>{key === "eyes" ? t("owner.studio.message036") : t("owner.studio.message037")}<input aria-label={key === "eyes" ? t("owner.studio.message038") : t("owner.studio.message039")} type="range" min="0" max="100" value={model.current.anchors[key][1] * 100} onChange={event => adjust(model => { model.anchors[key][1] = Number(event.target.value) / 100; })} /></label>)}
      <div className="action-row"><button className="btn" onClick={() => void run(async generation => { const bytes = await buildStudioPack(model.current); if (generation === epoch.current) { download(bytes, "avatar-sprite.zip"); setNotice(t("owner.studio.message040")); } })}>{t("owner.studio.message041")}</button><button className="btn" disabled={model.current.cropLocked} onClick={() => void run(async generation => { const bytes = await exportStudioProject(model.current); if (generation === epoch.current) { download(bytes, "avatar-project.zip"); setNotice(t("owner.studio.message042")); } })}>{t("owner.studio.message043")}</button><button className="btn" onClick={() => void run(save)}>{t("owner.studio.message044")}</button></div>
      <label>{t("owner.studio.message045")}<input aria-label={t("owner.studio.message046")} type="file" accept="application/zip,.zip" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void run(generation => restore(file, generation)); }} /></label>
    </fieldset>
    <fieldset disabled={busy || !saved}><legend>{t("owner.studio.message047")}</legend><p>{t("owner.studio.message048")}</p><button className="btn" disabled={published} onClick={() => void run(publish)}>{t("owner.studio.message049")}</button><label>{t("owner.studio.message050")}<select aria-label={t("owner.studio.message051")} value={target} onChange={event => setTarget(event.target.value)}><option value="">{t("owner.studio.message052")}</option>{devices.map(device => <option key={device.id} value={device.id}>{device.label} · {device.id}</option>)}</select></label><button className="btn" disabled={!published || !target} onClick={() => void run(grant)}>{t("owner.studio.message053")}</button></fieldset>
    <p role="status">{busy ? t("owner.studio.message054") : notice}</p>
  </section>;
}
