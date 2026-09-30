import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import type { OwnerClient } from "./client.js";
import { decodeManagement } from "./management.js";

interface Profile { id: string; revision: number; adapter: "doubao-v3-sse" | "openai-speech-binary-v1"; endpoint: string; auth_mode: "api-key" | "bearer" | "none"; voice: string; model: string; allow_lan: number; allow_loopback: number; secret: number }
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function profiles(value: unknown): Profile[] {
  if (!object(value) || !Array.isArray(value.profiles) || !value.profiles.every(row => object(row)
    && typeof row.id === "string" && /^[a-f0-9]{32}$/.test(row.id) && Number.isSafeInteger(row.revision)
    && ["doubao-v3-sse", "openai-speech-binary-v1"].includes(String(row.adapter)) && ["api-key", "bearer", "none"].includes(String(row.auth_mode))
    && ["endpoint", "voice", "model"].every(key => typeof row[key] === "string") && ["allow_lan", "allow_loopback", "secret"].every(key => row[key] === 0 || row[key] === 1))) throw Error(t("owner.speech.message001"));
  return value.profiles as Profile[];
}
const categories = [["assistant_reply", t("owner.speech.message002")], ["action_result", t("owner.speech.message003")], ["agent_result", t("owner.speech.message004")], ["attention", t("owner.speech.message005")]] as const;
export function SpeechSettings({ client }: { client: OwnerClient }) {
  const [rows, setRows] = useState<Profile[]>([]), [devices, setDevices] = useState<ReturnType<typeof decodeManagement>["devices"]>([]);
  const [id, setId] = useState(""), [adapter, setAdapter] = useState("doubao-v3-sse"), [auth, setAuth] = useState("api-key");
  const [endpoint, setEndpoint] = useState("https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse"), [voice, setVoice] = useState("zh_female_vv_uranus_bigtts"), [model, setModel] = useState("seed-tts-2.0"), [secret, setSecret] = useState("");
  const [lan, setLan] = useState(false), [loopback, setLoopback] = useState(false), [device, setDevice] = useState("");
  const [classes, setClasses] = useState<string[]>([]), [calls, setCalls] = useState(""), [bytes, setBytes] = useState("");
  const [tts, setTts] = useState(false), [avatar, setAvatar] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const epoch = useRef(0), flight = useRef(false);
  useEffect(() => { void run(refresh); return () => { epoch.current++; }; }, [client]);
  async function refresh() {
    const generation = epoch.current;
    const [values, catalogue] = await Promise.all([client.request("/v2/owner/presentation/profiles"), client.request("/v2/owner/management")]);
    if (generation !== epoch.current) return;
    setRows(profiles(values)); setDevices(decodeManagement(catalogue).devices.filter(row => row.revoked_at === null));
  }
  async function run(operation: () => Promise<void>) {
    if (flight.current) return;
    flight.current = true; setBusy(true); setMessage(""); const generation = epoch.current;
    try { await operation(); }
    catch (error) { if (generation === epoch.current) setMessage(error instanceof Error ? error.message : t("owner.speech.message006")); }
    finally { if (generation === epoch.current) { flight.current = false; setBusy(false); } }
  }
  function select(value: string) {
    setId(value); setSecret("");
    const selected = rows.find(row => row.id === value);
    if (selected) { setAdapter(selected.adapter); setAuth(selected.auth_mode); setEndpoint(selected.endpoint); setVoice(selected.voice); setModel(selected.model); setLan(selected.allow_lan === 1); setLoopback(selected.allow_loopback === 1); }
  }
  async function saveProfile() {
    const generation = epoch.current;
    const body = { endpoint, auth_mode: auth, voice, model, allow_lan: lan, allow_loopback: loopback };
    const credential = secret; setSecret("");
    const saved = await client.request(id ? `/v2/owner/presentation/profiles/${id}` : "/v2/owner/presentation/profiles", { method: id ? "PATCH" : "POST", body: JSON.stringify(id ? body : { adapter, ...body }) });
    if (generation !== epoch.current) return;
    if (!object(saved) || typeof saved.id !== "string" || !/^[a-f0-9]{32}$/.test(saved.id)) throw Error(t("owner.speech.message007"));
    setId(saved.id);
    if (credential) await client.request(`/v2/owner/presentation/profiles/${saved.id}/secret`, { method: "POST", body: JSON.stringify({ secret: credential }) });
    await refresh(); if (generation === epoch.current) setMessage(t("owner.speech.message008"));
  }
  const selectedDevice = devices.find(row => row.id === device);
  async function grant() {
    const count = Number(calls), limit = Number(bytes), generation = epoch.current;
    if (!id || !selectedDevice || !Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(limit) || limit < 1) throw Error(t("owner.speech.message009"));
    await client.request("/v2/owner/presentation/grants", { method: "POST", body: JSON.stringify({ profile_id: id, device_id: device, generation: selectedDevice.authorization.generation, classes, max_calls: count, max_bytes: limit }) });
    if (generation === epoch.current) setMessage(t("owner.speech.message010"));
  }
  async function preferences() {
    const generation = epoch.current, target = device;
    if (!target) throw Error(t("owner.speech.message011"));
    const current = await client.request(`/v2/owner/presentation/devices/${encodeURIComponent(target)}/preferences`);
    if (generation !== epoch.current) return;
    if (!object(current) || !Number.isSafeInteger(current.revision)) throw Error(t("owner.speech.message012"));
    await client.request("/v2/owner/presentation/preferences", { method: "POST", body: JSON.stringify({ device_id: target, expected_revision: current.revision, desired_tts: tts, desired_avatar: avatar, ...(id ? { profile_id: id } : {}) }) });
    if (generation === epoch.current) setMessage(t("owner.speech.message013"));
  }
  async function hitl(enabled: boolean) {
    const generation = epoch.current;
    if (enabled && !device) throw Error(t("owner.speech.message014"));
    await client.request("/v2/owner/presentation/hitl", { method: "POST", body: JSON.stringify({ enabled, ...(enabled ? { device_id: device } : {}) }) });
    if (generation === epoch.current) setMessage(enabled ? t("owner.speech.message015") : t("owner.speech.message016"));
  }
  return <section><h1>{t("owner.speech.message017")}</h1><p>{t("owner.speech.message018")}</p>
    <button className="btn" disabled={busy} onClick={() => void run(refresh)}>{t("owner.speech.message019")}</button>
    <form onSubmit={event => { event.preventDefault(); void run(saveProfile); }}><fieldset className="form-grid" disabled={busy}><legend>{t("owner.speech.message020")}</legend>
      <label>{t("owner.speech.message021")}<select aria-label={t("owner.speech.message022")} value={id} onChange={event => select(event.target.value)}><option value="">{t("owner.speech.message023")}</option>{rows.map(row => <option key={row.id} value={row.id}>{row.adapter} · {row.id} · v{row.revision}{row.secret ? t("owner.speech.message024") : ""}</option>)}</select></label>
      <label>{t("owner.speech.message025")}<select aria-label={t("owner.speech.message026")} disabled={!!id} value={adapter} onChange={event => { setAdapter(event.target.value); setAuth(event.target.value === "doubao-v3-sse" ? "api-key" : "bearer"); }}><option value="doubao-v3-sse">{t("owner.speech.message027")}</option><option value="openai-speech-binary-v1">{t("owner.speech.message028")}</option></select></label>
      <label>{t("owner.speech.message029")}<select aria-label={t("owner.speech.message030")} value={auth} onChange={event => setAuth(event.target.value)}>{adapter === "doubao-v3-sse" ? <option value="api-key">X-Api-Key</option> : <><option value="bearer">Bearer</option><option value="none">{t("owner.speech.message031")}</option></>}</select></label>
      <label>{t("owner.speech.message032")}<input type="url" required value={endpoint} onChange={event => setEndpoint(event.target.value)} /></label>
      <label><input type="checkbox" checked={lan} onChange={event => setLan(event.target.checked)} />{t("owner.speech.message033")}</label>
      <label><input type="checkbox" checked={loopback} onChange={event => setLoopback(event.target.checked)} />{t("owner.speech.message034")}</label>
      <label>{t("owner.speech.message035")}<input required value={voice} onChange={event => setVoice(event.target.value)} /></label><label>{t("owner.speech.message036")}<input required value={model} onChange={event => setModel(event.target.value)} /></label>
      <label>{t("owner.speech.message037")}<input type="password" autoComplete="off" maxLength={4096} value={secret} onChange={event => setSecret(event.target.value)} /></label><p>{t("owner.speech.message038")}</p>
      <div className="action-row"><button className="btn primary">{t("owner.speech.message039")}</button><button className="btn" type="button" disabled={!id} onClick={() => void run(async () => { const generation = epoch.current; await client.request(`/v2/owner/presentation/profiles/${id}/revoke`, { method: "POST", body: "{}" }); if (generation === epoch.current) { setMessage(t("owner.speech.message040")); setId(""); } await refresh(); })}>{t("owner.speech.message041")}</button></div>
    </fieldset></form>
    <fieldset className="form-grid" disabled={busy}><legend>{t("owner.speech.message042")}</legend><label>{t("owner.speech.message043")}<select aria-label={t("owner.speech.message044")} value={device} onChange={event => setDevice(event.target.value)}><option value="">{t("owner.speech.message045")}</option>{devices.map(row => <option key={row.id} value={row.id}>{row.label || row.id} · generation {row.authorization.generation}</option>)}</select></label>
      <p>{t("owner.speech.message046")}{selectedDevice?.authorization.generation ?? t("owner.speech.message047")}{t("owner.speech.message048")}</p>
      {categories.map(([key, label]) => <label key={key}><input type="checkbox" checked={classes.includes(key)} onChange={event => setClasses(value => event.target.checked ? [...value, key] : value.filter(item => item !== key))} />{t("owner.speech.message049")}{label}</label>)}
      <label>{t("owner.speech.message050")}<input type="number" min="1" step="1" value={calls} onChange={event => setCalls(event.target.value)} /></label><label>{t("owner.speech.message051")}<input type="number" min="1" step="1" value={bytes} onChange={event => setBytes(event.target.value)} /></label>
      <button className="btn" disabled={!id || !device} onClick={() => void run(grant)}>{t("owner.speech.message052")}</button>
    </fieldset>
    <fieldset className="form-grid" disabled={busy || !device}><legend>{t("owner.speech.message053")}</legend><p>{t("owner.speech.message054")}</p>
      <label><input type="checkbox" checked={tts} onChange={event => setTts(event.target.checked)} />{t("owner.speech.message055")}</label><label><input type="checkbox" checked={avatar} onChange={event => setAvatar(event.target.checked)} />{t("owner.speech.message056")}</label>
      <button className="btn" onClick={() => void run(preferences)}>{t("owner.speech.message057")}</button>
      <div className="action-row"><button className="btn" onClick={() => void run(() => hitl(true))}>{t("owner.speech.message058")}</button><button className="btn" onClick={() => void run(() => hitl(false))}>{t("owner.speech.message059")}</button></div>
    </fieldset><p role="status">{message}</p></section>;
}
