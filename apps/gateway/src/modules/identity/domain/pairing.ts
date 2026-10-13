export interface PairingChallenge {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
  requested_protocol_version: string | null;
  requested_capabilities: string | null;
  requested_profile: string | null;
}

export type LegacyPairingChallenge = Pick<
  PairingChallenge,
  "code" | "device_id" | "label" | "requested_at" | "expires_at" | "approved_at"
>;
