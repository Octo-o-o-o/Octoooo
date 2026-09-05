import { signedCallbackUrl } from "../callbacks.js";
import type { Activity, PresentationCap } from "../types.js";

export interface NtfyConfig {
  serverUrl: string;
  topic: string;
  callbackBaseUrl: string;
  callbackSecret: string;
  accessToken?: string;
  priority?: number;
}

const SUMMARY_FALLBACK = "有更新";

function summaryText(activity: Activity): string {
  return activity.title.length > 0 ? activity.title : SUMMARY_FALLBACK;
}

export class NtfyAdapter {
  constructor(
    readonly config: NtfyConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  callbackUrl(activityId: string): string {
    return signedCallbackUrl(
      this.config.callbackBaseUrl,
      this.config.callbackSecret,
      "ntfy",
      activityId,
    );
  }

  async publish(
    activity: Activity,
    presentation: PresentationCap = "summary",
  ): Promise<void> {
    if (presentation === "silent") return;
    const title =
      presentation === "full" ? activity.title : summaryText(activity);
    const payload: Record<string, unknown> = {
      topic: this.config.topic,
      title,
      actions: [
        {
          action: "http",
          label: "确认收到",
          url: this.callbackUrl(activity.id),
          method: "POST",
          clear: true,
        },
      ],
    };
    if (presentation === "full") {
      payload.message = activity.body;
    }
    if (this.config.priority !== undefined) {
      payload.priority = this.config.priority;
    }
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.accessToken !== undefined) {
      headers.Authorization = `Bearer ${this.config.accessToken}`;
    }
    const response = await this.fetchImpl(this.config.serverUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`ntfy publish HTTP ${response.status}`);
    }
  }
}
