import { spawn } from "node:child_process";
import { signedCallbackUrl } from "../callbacks.js";
import { notificationForPresentation } from "../presentation.js";
import type { Activity, PresentationCap } from "../types.js";
import { presentationAllowsPublish } from "../visibility.js";

export interface CommandRunner {
  run(command: string, args: string[], signal?: AbortSignal): Promise<void>;
}

const systemRunner: CommandRunner = {
  run: (command, args, signal) =>
    new Promise<void>((resolve, reject) => {
      const child = spawn(command, args, { stdio: "ignore", ...(signal === undefined ? {} : { signal }) });
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`${command} exited ${String(code)}`));
      });
    }),
};

export interface MacNotifierConfig {
  callbackBaseUrl: string;
  callbackSecret: string;
  terminalNotifierCommand?: string;
}

export interface MacNotificationResult {
  backend: "terminal-notifier" | "osascript" | "skipped";
  interactive: boolean;
}

function assertConfig(config: MacNotifierConfig): void {
  let parsed: URL;
  try {
    parsed = new URL(config.callbackBaseUrl);
  } catch {
    throw new Error("mac-notifier 配置无效：callbackBaseUrl 不是合法 URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("mac-notifier 配置无效：callbackBaseUrl 必须是 http/https URL");
  }
  if (
    typeof config.callbackSecret !== "string" ||
    config.callbackSecret.length === 0
  ) {
    throw new Error("mac-notifier 配置无效：callbackSecret 不能为空");
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export class MacNotifier {
  constructor(
    private readonly config: MacNotifierConfig,
    private readonly runner: CommandRunner = systemRunner,
  ) {
    assertConfig(config);
  }

  callbackUrl(activityId: string): string {
    return signedCallbackUrl(
      this.config.callbackBaseUrl,
      this.config.callbackSecret,
      "mac",
      activityId,
    );
  }

  async notify(
    activity: Activity,
    presentation: PresentationCap = "summary",
    current: () => Activity | null = () => activity,
    signal?: AbortSignal,
  ): Promise<MacNotificationResult> {
    if (!presentationAllowsPublish(presentation)) {
      return { backend: "skipped", interactive: false };
    }
    const projection = () => {
      const value = signal?.aborted ? null : current();
      if (value === null || value.status === "read" || value.status === "dismissed") return null;
      const projected = notificationForPresentation(value, presentation);
      return { title: projected.title, message: presentation === "full" ? projected.body : projected.title };
    };
    const initial = projection();
    if (initial === null) return { backend: "skipped", interactive: false };
    const callbackUrl = this.callbackUrl(activity.id);
    const terminalNotifier =
      this.config.terminalNotifierCommand ?? "terminal-notifier";
    const callbackCommand =
      `/usr/bin/curl --fail --silent --show-error --request POST ${shellQuote(callbackUrl)} >/dev/null`;
    try {
      await this.runner.run(terminalNotifier, [
        "-title",
        initial.title,
        "-message",
        initial.message,
        "-group",
        `octoooo-${activity.id}`,
        "-execute",
        callbackCommand,
      ], signal);
      return { backend: "terminal-notifier", interactive: true };
    } catch {
      const fallback = projection();
      if (fallback === null) return { backend: "skipped", interactive: false };
      await this.runner.run("/usr/bin/osascript", [
        "-e",
        "on run argv",
        "-e",
        "display notification (item 2 of argv) with title (item 1 of argv)",
        "-e",
        "end run",
        "--",
        fallback.title,
        fallback.message,
      ], signal);
      return { backend: "osascript", interactive: false };
    }
  }

  async remove(activityId: string): Promise<boolean> {
    const terminalNotifier =
      this.config.terminalNotifierCommand ?? "terminal-notifier";
    try {
      await this.runner.run(terminalNotifier, [
        "-remove",
        `octoooo-${activityId}`,
      ]);
      return true;
    } catch {
      return false;
    }
  }
}
