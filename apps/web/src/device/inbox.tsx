import { createRequestId } from "@anyvia/client";
import { t } from "../shared/i18n.js";
import { useEffect, useId, useRef, useState } from "react";
import type { Activity } from "@anyvia/contracts/types";
import { ClientFailure, type DeviceClient } from "@anyvia/client";

export function History({ client }: { client: DeviceClient }) {
  const [rows, setRows] = useState<Activity[]>([]), [error, setError] = useState(""), [loading, setLoading] = useState(true);
  useEffect(() => {
    let current = true;
    void client.activities(true).then(value => { if (current) setRows(value.activities.filter(row => row.status !== "unread")); }, error => { if (current) setError(error instanceof Error ? error.message : t("device.inbox.message001")); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [client]);
  return <section><h1>{t("device.inbox.message002")}</h1><p>{t("device.inbox.message003")}</p>{loading ? <p role="status">{t("device.inbox.message004")}</p> : !rows.length && !error ? <p>{t("device.inbox.message005")}</p> : null}
    <ul className="activity-list">{rows.map(row => <li key={row.id}><h2>{row.title}</h2><p className="activity-body">{row.body}</p><p>{row.status} · <time dateTime={row.updated_at}>{new Date(row.updated_at).toLocaleString()}</time></p></li>)}</ul><p role="alert">{error}</p></section>;
}

export function Reply({ client, allowed, activityId }: { client: DeviceClient; allowed: boolean; activityId?: string }) {
  const formId = useId();
  const [text, setText] = useState(""), [message, setMessage] = useState(""), [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState<{ text: string; request_id: string; activity_id?: string } | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  async function send() {
    if (pending || !allowed) return;
    const input = uncertain ?? { text: text.trim(), request_id: createRequestId(), ...(activityId ? { activity_id: activityId } : {}) };
    if (!input.text) return;
    setPending(true); setMessage(""); setUncertain(input);
    try {
      const receipt = await client.reply(input);
      if (live.current) { setMessage(t("device.inbox.message006", { p0: receipt.reply.id })); setText(""); setUncertain(null); }
    } catch (error) {
      if (live.current) {
        const rejected = error instanceof ClientFailure && error.status >= 400 && error.status < 500;
        if (rejected) setUncertain(null);
        setMessage(`${error instanceof Error ? error.message : t("device.inbox.message007")}${rejected ? t("device.inbox.message008") : t("device.inbox.message009")}`);
      }
    }
    finally { if (live.current) setPending(false); }
  }
  return <section aria-labelledby={`${formId}-title`}><h2 id={`${formId}-title`}>{t("device.inbox.message010")}</h2><p>{t("device.inbox.message011")}</p>
    <form onSubmit={event => { event.preventDefault(); void send(); }}><label htmlFor={`${formId}-text`}>{t("device.inbox.message012")}</label><textarea id={`${formId}-text`} value={text} maxLength={4000} disabled={!allowed || pending || uncertain !== null} onChange={event => setText(event.target.value)} />
      <button className="btn" disabled={!allowed || pending || !text.trim()}>{pending ? t("device.inbox.message013") : uncertain ? t("device.inbox.message014") : t("device.inbox.message015")}</button>
      {uncertain ? <p>{t("device.inbox.message016")}{uncertain.request_id}{t("device.inbox.message017")}</p> : null}<p role="status">{message}</p>{!allowed ? <p>{t("device.inbox.message018")}</p> : null}</form></section>;
}
