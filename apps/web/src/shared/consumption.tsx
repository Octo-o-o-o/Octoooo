import { t } from "./i18n.js";
import { useEffect, useState } from "react";
import type { ConsumptionResponse, ConsumptionView } from "@anyvia/contracts/resources";

export function consumptionMoney(value: bigint | null): string {
  return value === null ? t("shared.consumption.message001") : `$${(value / 1_000_000n).toLocaleString()}.${String(value % 1_000_000n).padStart(6, "0")}`;
}
function series(facts: ConsumptionView[]) {
  const end = facts.map(fact => fact.to).sort().at(-1);
  if (!end) return [];
  return Array.from({ length: 30 }, (_, index) => {
    const day = new Date(Date.parse(end) + (index - 30) * 86_400_000).toISOString().slice(0, 10);
    let tokens: bigint | null = null, cost: bigint | null = null;
    for (const fact of facts) {
      for (const row of fact.days) {
        if (row.day !== day) continue;
        if (row.total_tokens !== null) tokens = (tokens ?? 0n) + BigInt(row.total_tokens);
        if (row.reference_cost_microusd !== null) cost = (cost ?? 0n) + BigInt(row.reference_cost_microusd);
      }
    }
    return { day, tokens, cost };
  });
}
export function Consumption({ load }: { load(): Promise<ConsumptionResponse> }) {
  const [response, setResponse] = useState<ConsumptionResponse | null>(null), [error, setError] = useState(""), [refresh, setRefresh] = useState(0);
  const [tool, setTool] = useState("all"), [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let live = true; setResponse(null); setError("");
    void load().then(value => { if (live) setResponse(value); }).catch(error => { if (live) setError(error instanceof Error ? error.message : t("shared.consumption.message002")); });
    return () => { live = false; };
  }, [load, refresh]);
  const facts = response?.facts ?? [], tools = [...new Set(facts.map(fact => fact.tool))];
  const activeTool = tools.includes(tool) ? tool : "all", chosen = activeTool === "all" ? facts : facts.filter(fact => fact.tool === activeTool);
  const rows = series(chosen), focus = rows.find(row => row.day === selected) ?? rows.at(-1);
  const calendars = [...new Set(chosen.map(fact => `${fact.time_zone} / ${fact.day_boundary ?? "00:00"}`))];
  const tokenMax = Math.max(1, ...rows.map(row => Number(row.tokens ?? 0))), costMax = Math.max(1, ...rows.map(row => Number(row.cost ?? 0)));
  return <section><h1>{t("shared.consumption.message003")}</h1><p>{t("shared.consumption.message004")}</p><button className="btn" onClick={() => setRefresh(value => value + 1)}>{t("shared.consumption.message005")}</button>
    <p role="alert">{error}</p>{!response && !error ? <p role="status">{t("shared.consumption.message006")}</p> : null}
    {response?.configured === false ? <p>{t("shared.consumption.message007")}</p> : response && !facts.length ? <p>{t("shared.consumption.message008")}</p> : null}
    {facts.length ? <><label htmlFor="consumption-tool">{t("shared.consumption.message009")}</label><select id="consumption-tool" value={activeTool} onChange={event => { setTool(event.target.value); setSelected(null); }}><option value="all">{t("shared.consumption.message010")}</option>{tools.map(id => <option key={id}>{id}</option>)}</select>
      <p>{t("shared.consumption.message011")}{calendars.join("；")}{calendars.length > 1 ? t("shared.consumption.message012") : ""}</p>
      {chosen.some(fact => fact.stale || fact.failure) ? <p role="status">{t("shared.consumption.message013")}</p> : null}
      {chosen.some(fact => fact.source_coverage.cost !== "complete" || fact.requested_range_coverage.cost !== "complete") ? <p>{t("shared.consumption.message014")}</p> : null}
      <p aria-live="polite">{focus?.day ?? t("shared.consumption.message015")} · Token：{focus?.tokens?.toLocaleString() ?? t("shared.consumption.message016")}{t("shared.consumption.message017")}{consumptionMoney(focus?.cost ?? null)}</p>
      <svg viewBox="0 0 640 240" role="img" aria-label={t("shared.consumption.message018")} style={{ width: "100%", maxHeight: 300 }}>
        {rows.map((row, index) => <g key={row.day}>{row.tokens !== null ? <rect x={16 + index * 20} y={210 - Number(row.tokens) / tokenMax * 180} width={10} height={Math.max(1, Number(row.tokens) / tokenMax * 180)} fill="currentColor" opacity={selected && selected !== row.day ? .2 : .6} /> : null}
          {row.cost !== null ? <circle cx={21 + index * 20} cy={210 - Number(row.cost) / costMax * 180} r={3} fill="var(--accent, #c75c31)" /> : null}
          {row.cost !== null && index > 0 && rows[index - 1]!.cost !== null ? <line x1={1 + index * 20} y1={210 - Number(rows[index - 1]!.cost) / costMax * 180} x2={21 + index * 20} y2={210 - Number(row.cost) / costMax * 180} stroke="var(--accent, #c75c31)" /> : null}</g>)}
        <text x="16" y="235" fill="currentColor">{rows[0]?.day}</text><text x="620" y="235" textAnchor="end" fill="currentColor">{rows.at(-1)?.day}</text>
      </svg>
      <details><summary>{t("shared.consumption.message019")}</summary><table><caption>{t("shared.consumption.message020")}</caption><thead><tr><th scope="col">{t("shared.consumption.message021")}</th><th scope="col">Token</th><th scope="col">{t("shared.consumption.message022")}</th></tr></thead><tbody>{rows.map(row => <tr key={row.day}><th scope="row"><button className="btn" aria-pressed={selected === row.day} onClick={() => setSelected(row.day)}>{row.day}</button></th><td>{row.tokens?.toLocaleString() ?? t("shared.consumption.message023")}</td><td>{consumptionMoney(row.cost)}</td></tr>)}</tbody></table></details>
    </> : null}
  </section>;
}
