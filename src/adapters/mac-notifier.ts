import { spawn } from "node:child_process";
import { signCallback } from "../callbacks.js";
import type { Activity } from "../types.js";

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
  backend: "terminal-notifier" | "osascript";
  interactive: boolean;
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
    const signature = signCallback(
      this.config.callbackSecret,
      "mac",
      activityId,
    );
    return `${this.config.callbackBaseUrl.replace(/\/$/, "")}/v1/callbacks/mac/${activityId}/${signature}`;
  }

  async notify(activity: Activity): Promise<MacNotificationResult> {
    const callbackUrl = this.callbackUrl(activity.id);
    const terminalNotifier =
      this.config.terminalNotifierCommand ?? "terminal-notifier";
    const callbackCommand =
      `/usr/bin/curl --fail --silent --show-error --request POST ${shellQuote(callbackUrl)} >/dev/null`;
    try {
      await this.runner.run(terminalNotifier, [
        "-title",
        activity.title,
        "-message",
        activity.body,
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
        activity.title,
        activity.body,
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
