import { t } from "../shared/i18n.js";
import { useEffect, useState } from "react";
import type { DeviceClient, SyncItem } from "@anyvia/client";
import type { Activity } from "@anyvia/contracts/types";
import type { SourceObservation } from "@anyvia/contracts/resources";
import { usePreference, stringArray } from "../shared/preferences.js";
export const widgets = [{ id: "clock", label: t("device.dashboard.message001") }, { id: "date", label: t("device.dashboard.message002") }, { id: "inbox", label: t("device.dashboard.message003") }, { id: "sources", label: t("device.dashboard.message004") }, { id: "status", label: t("device.dashboard.message005") }, { id: "today", label: t("device.dashboard.message006") }];
const defaultWidgets = widgets.filter(widget => widget.id !== "date").map(widget => widget.id);
function useWidgets(): [string[], (ids: string[]) => void] { const [raw, save] = usePreference("octoooo.deskWidgets", JSON.stringify(defaultWidgets)); return [stringArray(raw, defaultWidgets), ids => save(JSON.stringify(ids))]; }
export function WidgetSettings() { const [enabled, save] = useWidgets(); return <fieldset><legend>{t("device.dashboard.message007")}</legend>{widgets.map(widget => <label key={widget.id}><input type="checkbox" checked={enabled.includes(widget.id)} onChange={event => save(event.target.checked ? [...enabled, widget.id] : enabled.filter(id => id !== widget.id))} />{t("device.dashboard.message008")}{widget.label}{t("device.dashboard.message009")}</label>)}</fieldset>; }
export function Dashboard({ client, items, status, deviceId }: { client: DeviceClient; items: SyncItem[]; status: string; deviceId: string }) {
  const [enabled] = useWidgets(), [eink] = usePreference("octoooo.eink", "0"), [now, setNow] = useState(new Date());
  const [health, setHealth] = useState(t("device.dashboard.message010")), [today, setToday] = useState<{ received: number; read: number; dismissed: number } | null>(null), [error, setError] = useState("");
  const activities = items.filter(item => item.kind === "activity").map(item => item.value as Activity).filter(row => row.status === "unread").sort((a, b) => b.created_at.localeCompare(a.created_at));
  const [sources, setSources] = useState<SourceObservation[]>([]);
  useEffect(() => { const timer = setInterval(() => { if (!document.hidden) setNow(new Date()); }, eink === "1" ? 60000 : 1000); return () => clearInterval(timer); }, [eink]);
  const wantsHealth = enabled.includes("status"), wantsToday = enabled.includes("today"), wantsSources = enabled.includes("sources");
  useEffect(() => {
    let live = true, pending = false;
    async function refresh() {
      if (pending || document.hidden) return; pending = true;
      try {
        await Promise.all([
          wantsSources ? client.sources().then(value => { if (live) setSources(value.observations); }).catch(() => { if (live) setSources([]); }) : Promise.resolve(),
          wantsHealth ? client.health().then(value => { if (live) setHealth(`${value.status} · v${value.version}`); }).catch(() => { if (live) setHealth(t("device.dashboard.message011")); }) : Promise.resolve(),
          wantsToday ? client.activities(true).then(value => { if (!live) return; const rows = value.activities.filter(row => new Date(row.created_at).toDateString() === new Date().toDateString()); setToday({ received: rows.length, read: rows.filter(row => row.status === "read").length, dismissed: rows.filter(row => row.status === "dismissed").length }); setError(""); }).catch(error => { if (live) { setToday(null); setError(error instanceof Error ? error.message : t("device.dashboard.message012")); } }) : Promise.resolve(),
        ]);
      } finally { pending = false; }
    }
    void refresh(); const timer = setInterval(() => void refresh(), 30000); document.addEventListener("visibilitychange", refresh); return () => { live = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [client, wantsHealth, wantsToday, wantsSources]);
  return <section><h1>{t("device.dashboard.message013")}</h1>{!enabled.length ? <p>{t("device.dashboard.message014")}</p> : null}<div className="dashboard-grid">{widgets.filter(widget => enabled.includes(widget.id)).map(widget => <section key={widget.id} className="dashboard-card" aria-label={widget.label}><h2>{widget.label}</h2>
    {widget.id === "clock" ? <p className="dashboard-clock"><time dateTime={now.toISOString()}>{now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", ...(eink === "1" ? {} : { second: "2-digit" }) })}</time></p> : widget.id === "date" ? <p>{now.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</p> : widget.id === "inbox" ? <><strong>{activities.length} {t("device.dashboard.message015")}</strong><ul>{activities.slice(0, 3).map(row => <li key={row.id}>{row.title}</li>)}</ul></> : widget.id === "sources" ? !sources.length ? <p>{t("device.dashboard.message016")}</p> : <><p>{t("device.dashboard.message017")}{sources.filter(row => row.availability === "healthy" && row.status === "running").length}</p><p>{t("device.dashboard.message018")}{sources.filter(row => row.availability === "healthy" && row.status === "needs_attention").length}</p><p>{t("device.dashboard.message019")}{sources.filter(row => row.availability !== "healthy").length}</p></> : widget.id === "status" ? <dl><dt>{t("device.dashboard.message020")}</dt><dd>{health}</dd><dt>{t("device.dashboard.message021")}</dt><dd>{status}</dd><dt>{t("device.dashboard.message022")}</dt><dd>{deviceId}</dd></dl> : <>{today ? <p>{t("device.dashboard.message023")}{today.received} {t("device.dashboard.message024")}{today.read} {t("device.dashboard.message025")}{today.dismissed}</p> : <p>{error || t("device.dashboard.message026")}</p>}<p>{t("device.dashboard.message027")}</p></>}
  </section>)}</div></section>;
}
