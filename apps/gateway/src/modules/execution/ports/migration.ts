export interface HandoffAuthorization {
  format: "anyvia.exclusive-handoff/1"; id: string; tenant: string; source_authority: string; target_authority: string;
  archive_id: string; archive_digest: string; fresh_owner: string; issued_at: number; expires_at: number;
  old_issuer_disabled: true; cleanup: Array<{ allocation: string; incarnation: string; service: string; capability_digest: string }>;
}
