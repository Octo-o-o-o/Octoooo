import { useSyncExternalStore } from "react";
const changed = "anyvia:preferences";
export function preference(key: string, fallback: string): string { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
export function setPreference(key: string, value: string): void { localStorage.setItem(key, value); window.dispatchEvent(new Event(changed)); }
export function usePreference(key: string, fallback: string): [string, (value: string) => void] {
  const value = useSyncExternalStore(listener => { window.addEventListener(changed, listener); window.addEventListener("storage", listener); return () => { window.removeEventListener(changed, listener); window.removeEventListener("storage", listener); }; }, () => preference(key, fallback), () => fallback);
  return [value, next => setPreference(key, next)];
}
export function stringArray(value: string, defaults: string[]): string[] { try { const rows: unknown = JSON.parse(value); return Array.isArray(rows) && rows.every(row => typeof row === "string") ? rows : defaults; } catch { return defaults; } }
