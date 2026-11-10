import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import type { OwnerClient } from "./client.js";
import { PairingQr } from "./pairing-qr.js";
export interface Device { id: string; label: string; target: string; revoked_at?: string | null }
export interface Pairing { code: string; device_id: string; label: string; expires_at: string; ignored?: boolean }
export interface PairingApproval { target: "web-surface" | "mac-notification"; role: "surface"; scopes: string[] }
function PairingCard({ pairing, busy, approve, ignore }: { pairing: Pairing; busy: boolean; approve(body: PairingApproval): void; ignore(): void }) {
  const [target, setTarget] = useState<PairingApproval["target"]>("web-surface"), [quota, setQuota] = useState(false);
  return <li><h3>{pairing.label}</h3><p>{pairing.device_id}</p><p className="pairing-digits">{pairing.code}</p><p>{t("owner.devices.message001")}{new Date(pairing.expires_at).toLocaleString()}</p>
    <label>{t("owner.devices.message002")}<select value={target} disabled={busy} onChange={event => setTarget(event.target.value as PairingApproval["target"])}><option value="web-surface">{t("owner.devices.target.surface")}</option><option value="mac-notification">{t("owner.devices.target.mac")}</option></select></label>
    <label><input type="checkbox" checked={quota} disabled={busy} onChange={event => setQuota(event.target.checked)} />{t("owner.devices.message003")}</label>
    <button className="btn primary" disabled={busy || Date.parse(pairing.expires_at) <= Date.now()} onClick={() => approve({ target, role: "surface", scopes: ["activity:view", "activity:read", "reply:create", ...(quota ? ["quota:view"] : [])] })}>{target === "web-surface" ? t("owner.devices.message004") : t("owner.devices.message005")}</button>
    {pairing.ignored ? <p role="status">已忽略此设备的授权提醒，仍可手动授权。</p> : <button className="btn" disabled={busy || Date.parse(pairing.expires_at) <= Date.now()} onClick={ignore}>忽略此设备</button>}
  </li>;
}
function DeviceCard({ device, client, busy, revoke }: { device: Device; client: OwnerClient; busy: boolean; revoke(): void }) {
  const [confirm, setConfirm] = useState(false), [rotating, setRotating] = useState(false), [token, setToken] = useState(""), [message, setMessage] = useState("");
  const epoch = useRef(0);
  useEffect(() => () => { epoch.current++; }, []);
  async function rotate() {
    const current = epoch.current; setRotating(true); setToken(""); setMessage(""); setConfirm(false);
    try {
      const response = await client.request<{ token?: unknown }>(`/v1/devices/${encodeURIComponent(device.id)}/rotate`, { method: "POST", body: "{}" });
      if (current !== epoch.current) return;
      if (typeof response.token !== "string" || response.token.length < 32 || response.token.length > 4096) throw new Error(t("owner.devices.message006"));
      setToken(response.token);
    } catch (error) { if (current === epoch.current) setMessage(error instanceof Error ? error.message : t("owner.devices.message007")); }
    finally { if (current === epoch.current) setRotating(false); }
  }
  return <li><h3>{device.label}</h3><p>{device.id} · {device.target === "web-surface" ? t("owner.devices.target.short.surface") : device.target === "mac-notification" ? t("owner.devices.target.mac") : device.target}</p>{device.revoked_at ? <p>{t("owner.devices.message008")}{new Date(device.revoked_at).toLocaleString()}</p> : <div className="action-row"><button className="btn" disabled={busy || rotating} onClick={() => { setConfirm(true); setToken(""); }}>{t("owner.devices.message009")}</button><button className="btn" disabled={busy || rotating} onClick={revoke}>{t("owner.devices.message010")}</button></div>}
    {confirm ? <section aria-label={t("owner.devices.message011")}><p>{t("owner.devices.message012")}</p><button className="btn primary" disabled={busy || rotating} onClick={() => void rotate()}>{t("owner.devices.message013")}</button><button className="btn" onClick={() => setConfirm(false)}>{t("owner.devices.message014")}</button></section> : null}
    {token ? <section><label>{t("owner.devices.message015")}<input type="password" readOnly value={token} autoComplete="off" /></label><p>{t("owner.devices.message016")}</p><button className="btn" onClick={() => { void navigator.clipboard.writeText(token).then(() => setMessage(t("owner.devices.message017")), () => setMessage(t("owner.devices.message018"))); }}>{t("owner.devices.message019")}</button><button className="btn" onClick={() => setToken("")}>{t("owner.devices.message020")}</button></section> : null}
    <p role="status">{rotating ? t("owner.devices.message021") : message}</p>
  </li>;
}
export function Devices({ devices, pairings, client, busy, approve, revoke, ignore, ignoredCount, clearIgnored }: { ignoredCount: number; ignore(pairing: Pairing): void; clearIgnored(): void; devices: Device[]; pairings: Pairing[]; client: OwnerClient; busy: boolean; approve(pairing: Pairing, body: PairingApproval): void; revoke(device: Device): void }) {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const focus = () => { section.current?.scrollIntoView({block:"start"}); section.current?.focus({preventScroll:true}); };
    focus(); window.addEventListener("anyvia:device-authorization", focus);
    return () => window.removeEventListener("anyvia:device-authorization", focus);
  }, []);
  return <section ref={section} tabIndex={-1} aria-label="设备授权"><h1>{t("owner.devices.message022")}</h1><PairingQr gatewayAddress={client.base} /><h2>{t("owner.devices.message023")}</h2>{pairings.length ? <ul className="activity-list">{pairings.map(row => <PairingCard key={row.code} pairing={row} busy={busy} approve={body => approve(row, body)} ignore={() => ignore(row)} />)}</ul> : <p>{t("owner.devices.message024")}</p>}<details><summary>高级</summary><p>已忽略 {ignoredCount} 个设备的授权提醒。忽略按设备 ID 保存，仅关闭提醒，不会授权或撤销设备；设备重置 ID 后视为新设备。</p><button className="btn" disabled={busy || ignoredCount === 0} onClick={clearIgnored}>清除忽略</button><p>清除后，仍有效及后续的设备请求会再次提醒。</p></details><h2>{t("owner.devices.message025")}</h2><ul className="activity-list">{devices.map(row => <DeviceCard key={`${row.id}:${row.revoked_at ?? "active"}`} device={row} client={client} busy={busy} revoke={() => revoke(row)} />)}</ul></section>;
}
