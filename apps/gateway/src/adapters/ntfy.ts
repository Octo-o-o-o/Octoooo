import { signedCallbackUrl } from "../callbacks.js";
import { notificationForPresentation } from "../presentation.js";
import type { Activity, PresentationCap } from "../types.js";
import { presentationAllowsPublish } from "../visibility.js";

export interface NtfyConfig {
  serverUrl: string;
  topic: string;
  callbackBaseUrl: string;
  callbackSecret: string;
  accessToken?: string;
  priority?: number;
}

function assertHttpUrl(value: string, field: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`ntfy 配置无效：${field} 不是合法 URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`ntfy 配置无效：${field} 必须是 http/https URL`);
  }
}

function assertConfig(config: NtfyConfig): void {
  assertHttpUrl(config.serverUrl, "serverUrl");
  if (typeof config.topic !== "string" || config.topic.trim().length === 0) {
    throw new Error("ntfy 配置无效：topic 不能为空");
  }
  assertHttpUrl(config.callbackBaseUrl, "callbackBaseUrl");
  if (
    typeof config.callbackSecret !== "string" ||
    config.callbackSecret.length === 0
  ) {
    throw new Error("ntfy 配置无效：callbackSecret 不能为空");
  }
}

export class NtfyAdapter {
  constructor(
    readonly config: NtfyConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    assertConfig(config);
  }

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
    signal?: AbortSignal,
  ): Promise<void> {
    if (!presentationAllowsPublish(presentation)) return;
    const projected = notificationForPresentation(activity, presentation);
    const payload: Record<string, unknown> = {
      topic: this.config.topic,
      title: projected.title,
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
      payload.message = projected.body;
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
      ...(signal === undefined ? {} : { signal }),
    });
    if (!response.ok) {
      throw new Error(`ntfy publish HTTP ${response.status}`);
    }
  }
}
