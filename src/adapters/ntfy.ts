import { signedCallbackUrl } from "../callbacks.js";
import type { Activity } from "../types.js";

export interface NtfyConfig {
  serverUrl: string;
  topic: string;
  callbackBaseUrl: string;
  callbackSecret: string;
  accessToken?: string;
  priority?: number;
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

  async publish(activity: Activity): Promise<void> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.accessToken !== undefined) {
      headers.Authorization = `Bearer ${this.config.accessToken}`;
    }
    const response = await this.fetchImpl(this.config.serverUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        topic: this.config.topic,
        title: activity.title,
        message: activity.body,
        ...(this.config.priority === undefined ? {} : { priority: this.config.priority }),
        actions: [
          {
            action: "http",
            label: "确认收到",
            url: this.callbackUrl(activity.id),
            method: "POST",
            clear: true,
          },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`ntfy publish HTTP ${response.status}`);
    }
  }
}
