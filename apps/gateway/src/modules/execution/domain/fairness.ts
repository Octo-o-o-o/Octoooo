import { HostError } from "@anyvia/contracts/host";

export interface FairCandidate { id: string; tenant: string; space: string; actor: string; createdAt: number; priority: 0 | 1; slotSeconds: number; eligible: boolean; large: boolean }
export interface FairCredit { key: string; deficit: number; weight: number; lastSelected: number; reservedFor: string | null }
/** Hierarchical DRR credit is persisted by the caller's same resource-pool transaction. */
export function fairSelection(candidates: FairCandidate[], credits: FairCredit[], now: number): { selected: FairCandidate | null; credits: FairCredit[] } {
  const all = credits.map(row => ({ ...row })); const map = new Map(all.map(row => [row.key, row]));
  const credit = (key: string) => { let row = map.get(key); if (!row) { row = { key, deficit: 0, weight: 1, lastSelected: 0, reservedFor: null }; all.push(row); map.set(key, row); } if (!Number.isFinite(row.deficit) || row.weight < 1 || row.weight > 100) throw new HostError("INVALID_REQUEST"); return row; };
  const waiting = candidates.filter(row => row.eligible); const selectionOrder = Math.max(0, ...all.map(row => row.lastSelected)) + 1;
  const blockedLarge = candidates.filter(row => row.large && now - row.createdAt >= 300000).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0];
  if (blockedLarge) credit(`tenant:${blockedLarge.tenant}`).reservedFor = blockedLarge.id;
  for (const row of all) if (row.reservedFor && !candidates.some(candidate => candidate.id === row.reservedFor)) row.reservedFor = null;
  const tenants = [...new Set(waiting.map(row => row.tenant))].sort((a, b) => credit(`tenant:${a}`).lastSelected - credit(`tenant:${b}`).lastSelected || a.localeCompare(b));
  for (const tenant of tenants) {
    const tc = credit(`tenant:${tenant}`); if (tc.deficit < 1) tc.deficit = Math.min(3600, tc.deficit + 30 * tc.weight);
    const spaces = [...new Set(waiting.filter(row => row.tenant === tenant).map(row => row.space))].sort((a, b) => credit(`space:${tenant}:${a}`).lastSelected - credit(`space:${tenant}:${b}`).lastSelected || a.localeCompare(b));
    for (const space of spaces) {
      const sc = credit(`space:${tenant}:${space}`); if (sc.deficit < 1) sc.deficit = Math.min(3600, sc.deficit + 30 * sc.weight);
      const members = [...new Set(waiting.filter(row => row.tenant === tenant && row.space === space).map(row => row.actor))].sort((a, b) => credit(`actor:${tenant}:${space}:${a}`).lastSelected - credit(`actor:${tenant}:${space}:${b}`).lastSelected || a.localeCompare(b));
      for (const actor of members) {
        const ac = credit(`actor:${tenant}:${space}:${actor}`); 
        const tasks = waiting.filter(row => row.tenant === tenant && row.space === space && row.actor === actor).sort((a, b) => Math.min(1, b.priority + Math.floor((now - b.createdAt) / 60000)) - Math.min(1, a.priority + Math.floor((now - a.createdAt) / 60000)) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
        const minimumCost = Math.min(...tasks.map(row => row.slotSeconds)); if (ac.deficit < minimumCost) ac.deficit = Math.min(3600, ac.deficit + 30 * ac.weight); if (sc.deficit < minimumCost) sc.deficit = Math.min(3600, sc.deficit + 30 * sc.weight); if (tc.deficit < minimumCost) tc.deficit = Math.min(3600, tc.deficit + 30 * tc.weight);
        const task = tasks.find(row => row.slotSeconds >= 1 && row.slotSeconds <= Math.min(tc.deficit, sc.deficit, ac.deficit) && (!tc.reservedFor || row.id === tc.reservedFor));
        if (!task) { ac.lastSelected = selectionOrder; continue; } for (const row of [tc, sc, ac]) row.deficit -= task.slotSeconds; const next = tasks.filter(row => row.id !== task.id); const nextCost = next.length ? Math.min(...next.map(row => row.slotSeconds)) : task.slotSeconds; if (ac.deficit < nextCost) ac.lastSelected = selectionOrder; if (sc.deficit < nextCost) sc.lastSelected = selectionOrder; if (tc.deficit < nextCost) tc.lastSelected = selectionOrder; if (tc.reservedFor === task.id) tc.reservedFor = null; return { selected: task, credits: all };
      }
    }
  }
  return { selected: null, credits: all };
}
