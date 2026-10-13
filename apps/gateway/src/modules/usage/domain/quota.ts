export interface QuotaWindowRow {
  provider: string;
  account: string;
  window_key: string;
  label: string;
  title: string | null;
  window_minutes: number | null;
  used_percent: number | null;
  resets_at: string | null;
  reset_description: string | null;
  confidence: string | null;
  sampled_at: string;
  received_at: string;
}
