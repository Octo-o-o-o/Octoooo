import { t } from "./i18n.js";
import { useEffect, useState, type ReactNode } from "react";
import type { Activity } from "@anyvia/contracts/types";
import { Dialog } from "./dialog.js";
export type ActivitySummary = Pick<Activity, "id" | "title" | "body" | "status" | "updated_at"> & Partial<Omit<Activity, "id" | "title" | "body" | "status" | "updated_at">>;
export function ActivityDetails({ activity, close, children, why }: { activity: ActivitySummary; close(): void; children?: ReactNode; why?(): Promise<unknown> }) {
  const [explanation, setExplanation] = useState<{ targets: string[]; reasons: string[]; decided_at: string } | null>(null), [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setExplanation(null); setNotice(""); }, [activity.id]);
  async function explain() {
    if (!why || busy) return; setBusy(true);
    try {
      const value = await why() as { targets?: unknown; reasons?: unknown; decided_at?: unknown };
      if (!value || !Array.isArray(value.targets) || !value.targets.every(target => typeof target === "string") || !Array.isArray(value.reasons) || !value.reasons.every(reason => typeof reason === "string") || typeof value.decided_at !== "string") throw Error(t("shared.activity.message001"));
      setExplanation(value as NonNullable<typeof explanation>);
    } catch (error) { setNotice(error instanceof Error ? error.message : t("shared.activity.message002")); }
    finally { setBusy(false); }
  }
  return <Dialog title={t("shared.activity.message003")} close={close}><h3>{activity.title}</h3><p className="activity-body">{activity.body}</p><dl><dt>{t("shared.activity.message004")}</dt><dd>{activity.status}</dd><dt>correlation_id</dt><dd>{activity.correlation_id ?? t("shared.activity.message005")}</dd><dt>{t("shared.activity.message006")}</dt><dd>{activity.source?.id ?? t("shared.activity.message007")}</dd><dt>{t("shared.activity.message008")}</dt><dd>{activity.urgency ?? t("shared.activity.message009")}</dd><dt>{t("shared.activity.message010")}</dt><dd>{activity.sensitivity ?? t("shared.activity.message011")}</dd><dt>{t("shared.activity.message012")}</dt><dd>{new Date(activity.updated_at).toLocaleString()}</dd></dl>
    {activity.deliveries?.length ? <section><h3>{t("shared.activity.message013")}</h3><ul>{activity.deliveries.map(delivery => <li key={delivery.surface_id}>{delivery.surface_id}：{delivery.status}{delivery.acknowledged_at ? ` · ${delivery.acknowledged_at}` : ""}</li>)}</ul></section> : null}
    <div className="action-row"><button className="btn" onClick={() => { void navigator.clipboard.writeText(activity.body).then(() => setNotice(t("shared.activity.message014")), () => setNotice(t("shared.activity.message015"))); }}>{t("shared.activity.message016")}</button>{why ? <button className="btn" disabled={busy} onClick={() => void explain()}>{t("shared.activity.message017")}</button> : null}</div>
    {explanation ? <section><h3>{t("shared.activity.message018")}</h3><ul>{explanation.targets.map(target => <li key={target}>{t("shared.activity.message019")}{target}</li>)}{explanation.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul><p>decided_at：{explanation.decided_at}</p></section> : null}{children}<p role="status">{notice}</p>
  </Dialog>;
}
