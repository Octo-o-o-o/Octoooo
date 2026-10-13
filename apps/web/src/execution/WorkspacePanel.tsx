import { useState } from "react";
type Row = Record<string, unknown>;
export function WorkspacePanel({ checkouts, busy, change }: { checkouts: Row[]; busy: boolean; change(path: string, input: unknown): Promise<boolean> }) {
  const [pending, setPending] = useState<{ task: string; input: unknown } | null>(null);
  return <section className="new-task"><h2>隔离工作区与 patch</h2><p>选择 Host 已登记的工作区。准备成功前任务保留等待状态；结果以 patch 产物返回。</p><form onSubmit={event => {
    event.preventDefault(); const values = new FormData(event.currentTarget); const next = pending ?? { task: String(values.get("task")), input: { request_id: crypto.randomUUID(), checkout_id: String(values.get("checkout")), operation: String(values.get("operation")) } }; setPending(next); void change(`tasks/${encodeURIComponent(next.task)}/workspace`, next.input).then(ok => { if (ok) setPending(null); });
  }}><label>任务 ID<input name="task" required disabled={!!pending}/></label><label>已登记隔离工作区<select name="checkout" required disabled={!!pending}><option value="">选择工作区</option>{checkouts.filter(row => row.mode === "isolated").map(row => <option key={String(row.id)} value={String(row.id)}>{String(row.name ?? row.id)} · {row.provisioned === false ? "待准备" : "可用"}</option>)}</select></label><label>操作<select name="operation" disabled={!!pending}><option value="checkout_create">准备已批准的 checkout</option><option value="patch_export">导出已结束任务的 patch</option></select></label><button disabled={busy || !checkouts.length}>{pending ? "核对同一操作" : "记录工作区操作"}</button></form></section>;
}
