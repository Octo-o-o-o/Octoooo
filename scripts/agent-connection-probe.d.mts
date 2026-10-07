export function runCheck(options: { matrix: string; cwd?: string }): {
  status: "valid"; schema_version: string; rows: number; modes: string[]; t0_connection_status: string;
};
