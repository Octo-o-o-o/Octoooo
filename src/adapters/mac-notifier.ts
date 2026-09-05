import { spawn } from "node:child_process";
import { signedCallbackUrl } from "../callbacks.js";
import type { Activity, PresentationCap } from "../types.js";

export interface CommandRunner {
  run(command: string, args: string[]): Promise<void>;
}

const systemRunner: CommandRunner = {
  run: (command, args) =>
    new Promise<void>((resolve, reject) => {
      const child = spawn(command, args, { stdio: "ignore" });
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

const SUMMARY_FALLBACK = "有更新";

function summaryText(activity: Activity): string {
  return activity.title.length > 0 ? activity.title : SUMMARY_FALLBACK;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export class MacNotifier {
  constructor(
    private readonly config: MacNotifierConfig,
    private readonly runner: CommandRunner = systemRunner,
  ) {}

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
  ): Promise<MacNotificationResult> {
    if (presentation === "silent") {
      return { backend: "skipped", interactive: false };
    }
    const title =
      presentation === "full" ? activity.title : summaryText(activity);
    const message = presentation === "full" ? activity.body : title;
    const callbackUrl = this.callbackUrl(activity.id);
    const terminalNotifier =
      this.config.terminalNotifierCommand ?? "terminal-notifier";
    const callbackCommand =
      `/usr/bin/curl --fail --silent --show-error --request POST ${shellQuote(callbackUrl)} >/dev/null`;
    try {
      await this.runner.run(terminalNotifier, [
        "-title",
        title,
        "-message",
        message,
        "-group",
        `octoooo-${activity.id}`,
        "-execute",
        callbackCommand,
      ]);
      return { backend: "terminal-notifier", interactive: true };
    } catch {
      await this.runner.run("/usr/bin/osascript", [
        "-e",
        "on run argv",
        "-e",
        "display notification (item 2 of argv) with title (item 1 of argv)",
        "-e",
        "end run",
        "--",
        title,
        message,
      ]);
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
