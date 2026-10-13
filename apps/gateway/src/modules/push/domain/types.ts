export type PushProvider = "apns" | "fcm" | "harmony";
export interface NativePushConfig {
  apns?: { keyFile: string; keyId: string; teamId: string; topic: string; sandbox: boolean };
  fcm?: { keyFile: string; projectId: string };
  harmony?: { keyFile: string; projectId: string; category: string; testMessage: boolean };
}
export interface PushNotice { notification_id: string; type: "octoooo.refresh"; title: "Anyvia"; body: "有更新，打开应用查看" }
export interface PushRegistration { device_id: string; fingerprint: string; provider: PushProvider; token: string; revision: string }
export type PushSender = (registration: PushRegistration, notice: PushNotice, authorized: () => boolean, signal: AbortSignal) => Promise<"accepted" | "skipped">;
