import { createRequestId } from "@anyvia/client";
import { t } from "../shared/i18n.js";
import type { DeviceSession } from "@anyvia/client/session";
import { Microphone } from "../shared/microphone.js";
import { useEffect, useRef, useState } from "react";
import { ClientFailure, type DeviceClient } from "@anyvia/client";
import type { AssistantActionResult, AssistantReply } from "@anyvia/contracts/resources";

type Pending = { kind: "turn"; input: Parameters<DeviceClient["assistantTurn"]>[0] }
  | { kind: "confirmation"; input: Parameters<DeviceClient["assistantConfirmation"]>[0] };

export function Assistant({ client, session, voiceAllowed }: { client: DeviceClient; session: DeviceSession | null; voiceAllowed: boolean }) {
  const [conversation, setConversation] = useState(() => createRequestId());
  const [text, setText] = useState(""), [reply, setReply] = useState<AssistantReply | null>(null), [result, setResult] = useState<AssistantActionResult | null>(null);
  const [pending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [expired, setExpired] = useState(false);
  const generation = useRef(0), flight = useRef(false);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    const until = reply?.confirmation?.expires_at;
    if (!until) { setExpired(false); return; }
    const remaining = Date.parse(until) - Date.now(); setExpired(remaining <= 0);
    const timer = setTimeout(() => setExpired(true), Math.max(0, remaining)); return () => clearTimeout(timer);
  }, [reply]);
  async function execute(request: Pending) {
    if (flight.current) return;
    flight.current = true; const current = generation.current; setBusy(true); setError(""); setPending(request);
    try {
      if (request.kind === "turn") {
        const next = await client.assistantTurn(request.input);
        if (current !== generation.current) return;
        setReply(next); setResult(null); setText("");
      } else {
        const next = await client.assistantConfirmation(request.input);
        if (current !== generation.current) return;
        setResult(next);
      }
      setPending(null);
    } catch (error) {
      if (current !== generation.current) return;
      if (error instanceof ClientFailure && error.status >= 400 && error.status < 500) setPending(null);
      setError(error instanceof Error ? error.message : t("device.assistant.message001"));
    } finally { if (current === generation.current) { setBusy(false); flight.current = false; } }
  }
  function confirm(option: "confirm" | "cancel") {
    if (!reply?.confirmation || expired) return;
    void execute({ kind: "confirmation", input: { conversation_id: reply.conversation_id, turn_id: reply.turn_id, confirmation_id: reply.confirmation.id, option } });
  }
  return <section><h1>{t("device.assistant.message002")}</h1><p>{t("device.assistant.message003")}</p>
    <form onSubmit={event => { event.preventDefault(); if (text.trim() && !pending) void execute({ kind: "turn", input: { conversation_id: conversation, turn_id: createRequestId(), text: text.trim() } }); }}>
      <label htmlFor="assistant-question">{t("device.assistant.message004")}</label><textarea id="assistant-question" value={text} disabled={busy || pending !== null} maxLength={1500} onChange={event => setText(event.target.value)} placeholder={t("device.assistant.message005")} />
      <button className="btn primary" disabled={busy || pending !== null || !text.trim()}>{t("device.assistant.message006")}</button>
      <button className="btn" type="button" disabled={busy || pending !== null} onClick={() => { generation.current++; setConversation(createRequestId()); setReply(null); setResult(null); setText(""); setError(""); }}>{t("device.assistant.message007")}</button>
    </form>
    <Microphone key={conversation} session={session} disabled={!voiceAllowed || busy || pending !== null} onText={setText} />
    <p role="alert">{error}</p>{busy ? <p role="status">{t("device.assistant.message008")}</p> : null}
    {pending && !busy ? <aside><p>{t("device.assistant.message009")}</p><button className="btn" onClick={() => void execute(pending)}>{t("device.assistant.message010")}</button></aside> : null}
    {reply ? <article aria-live="polite"><h2>{t("device.assistant.message011")}</h2><p className="activity-body">{reply.text}</p><p className="activity-meta">{reply.status}{reply.replayed ? t("device.assistant.message012") : ""}</p>
      {reply.confirmation && !result ? <section aria-labelledby="assistant-confirm-title"><h3 id="assistant-confirm-title">{t("device.assistant.message013")}</h3><p>{reply.confirmation.prompt}</p><p>{t("device.assistant.message014")}{reply.confirmation.target.title}</p><p>{expired ? t("device.assistant.message015") : t("device.assistant.message016", { p0: new Date(reply.confirmation.expires_at).toLocaleTimeString() })}</p><div className="action-row"><button className="btn primary" disabled={busy || pending !== null || expired} onClick={() => confirm("confirm")}>{t("device.assistant.message017")}</button><button className="btn" disabled={busy || pending !== null || expired} onClick={() => confirm("cancel")}>{t("device.assistant.message018")}</button></div></section> : null}
    </article> : null}
    {result ? <section aria-live="polite"><h2>{t("device.assistant.message019")}</h2><p>{result.text}</p><p>{result.status}{result.duplicate ? t("device.assistant.message020") : ""}</p></section> : null}
  </section>;
}
