import { useState } from "react";
type Row = Record<string, unknown>;
const ids = (text: string) => text.split(/[,，\s]+/u).filter(Boolean);
export function SourcePanel({ actor, sources, profiles, busy, save, remove, consent }: { actor: string; sources: Row[]; profiles: Row[]; busy: boolean; save(input: unknown): Promise<boolean>; remove(id: string): Promise<boolean>; consent(id: string, input: unknown): Promise<boolean> }) {
  const [name, setName] = useState(""), [text, setText] = useState(""), [recipients, setRecipients] = useState(actor), [domain, setDomain] = useState(""), [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const domains = [...new Set(profiles.flatMap(profile => profile.trust_domains as string[]))];
  return <section className="new-task"><h2>明确上传的来源</h2><p>只上传在这里填写的文本。读取许可与向收件人披露的同意分别核对；撤销来源后，旧任务的正文重传与产物读取会停止。</p>
    <form onSubmit={event => { event.preventDefault(); const input = pending ?? { id: crypto.randomUUID(), space_id: String(profiles.find(profile => (profile.trust_domains as string[]).includes(domain))?.space_id ?? ""), name, text, readers: [actor], recipients: [...new Set([actor, ...ids(recipients)])], trust_domains: [domain] }; setPending(input); void save(input).then(ok => { if (ok) { setPending(null); setName(""); setText(""); } }); }}>
      <label>来源名称<input required value={name} maxLength={120} disabled={!!pending} onChange={e => setName(e.target.value)}/></label>
      <label>允许内容进入的执行域<select required value={domain} disabled={!!pending} onChange={e => setDomain(e.target.value)}><option value="">选择已授权执行域</option>{domains.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>允许披露的成员 ID<input required value={recipients} disabled={!!pending} onChange={e => setRecipients(e.target.value)}/></label>
      <label>本次明确上传的文本<textarea required rows={5} value={text} disabled={!!pending} onChange={e => setText(e.target.value)}/></label><small>文本与提问合计最多 64 KiB；本地目录保持在所属电脑。</small>
      <button disabled={busy || !name || !domain || !text}>{pending ? "核对同一上传" : "保存文本及披露范围"}</button>
    </form>
    {sources.map(source => <article key={String(source.id)}><h3>{String(source.name)}</h3><p>允许收件人：{(source.recipients as string[]).join("、")}；执行域：{(source.trust_domains as string[]).join("、")}</p><button disabled={busy} onClick={() => void consent(String(source.id), { revision: source.revision, readers: [actor], recipients: [actor], trust_domains: [] })}>收回执行域披露同意</button><button disabled={busy} onClick={() => void remove(String(source.id))}>删除并登记恢复水位</button></article>)}
  </section>;
}
