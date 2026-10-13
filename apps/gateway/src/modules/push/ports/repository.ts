import type { Activity, PublicDevice } from "@anyvia/contracts/types";
import type { PushProvider, PushRegistration } from "../domain/types.js";
export interface PushRepository {
  getDevice(id: string): PublicDevice | null;
  getActivity(id: string): Activity | null;
  lastAttempt(deviceId: string): { state: string } | undefined;
  register(row: PushRegistration): void;
  remove(deviceId: string): void;
  registration(deviceId: string): PushRegistration | undefined;
  devices(): Array<{ device_id: string }>;
  beginAttempt(id: string, deviceId: string, provider: PushProvider, at: string): boolean;
  finishAttempt(id: string, state: string, at: string): void;
}
export interface PushAuthorization {
  active(id: string): boolean;
  fingerprint(id: string): string;
  description(id: string): { parent_id: string | null };
}
