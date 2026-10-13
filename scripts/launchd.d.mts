export interface LaunchdInstallHooks {
  platform?: string;
  preflight?: (replace?: boolean) => void;
  ensureInputs?: () => void;
  mkdir?: (path: string, options?: { recursive?: boolean; mode?: number }) => void;
  chmod?: (path: string, mode: number) => void;
  exists?: (path: string) => boolean;
  copyFile?: (source: string, destination: string) => void;
  writePlist?: (destination: string, replace: boolean) => string;
  runCommand?: (
    command: string,
    args: string[],
    allowFailure?: boolean,
  ) => { status: number | null; stdout: string; stderr: string };
  destination?: string;
  launchdDomain?: string;
  stdout?: { write: (value: string) => void };
}

export function install(replace?: boolean, hooks?: LaunchdInstallHooks): void;
export function writeValidatedPlist(
  destination: string,
  replace: boolean,
  hooks?: {
    runCommand?: (command: string, args: string[]) => unknown;
    randomSuffix?: () => string;
  },
): string;

export function summarizeLaunchdStatus(
  stdout: string,
  exitStatus: number | null,
): {
  status: "loaded" | "missing";
  label: string;
  running?: boolean;
  pid?: number;
  state?: string;
};
