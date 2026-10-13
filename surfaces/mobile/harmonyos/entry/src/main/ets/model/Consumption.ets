export interface ConsumptionTotals { total_tokens: number | null; input_tokens: number | null; output_tokens: number | null; reference_cost_microusd: string | null; }
export interface ConsumptionDay extends ConsumptionTotals { day: string; }
export interface ConsumptionCoverage { history: string; cost: string; }
export interface ConsumptionFact { observed_at: string | null; last_success_at: string | null; source_coverage: ConsumptionCoverage; requested_range_coverage: ConsumptionCoverage; key: string; tool: string; from: string; to: string; time_zone: string; summary: ConsumptionTotals; days: ConsumptionDay[]; stale: boolean; failure: string | null; }
export interface ConsumptionResponse { configured: boolean; facts: ConsumptionFact[]; }
export function consumptionTokens(value: number | null): string { return value === null || value === undefined ? '未知' : value.toLocaleString(); }
export function consumptionMoney(value: string | null): string {
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) return '未知';
  const padded = value.padStart(7, '0');
  return `$${padded.slice(0, -6)}.${padded.slice(-6).replace(/0{1,4}$/, '')}`;
}
