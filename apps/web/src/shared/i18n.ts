import { messages } from "./messages.zh-CN.js";
export const supportedLocales = ["zh-CN"] as const;
export type MessageKey = keyof typeof messages;
/** Product language is explicit; protocol identifiers and source text remain unchanged. */
export function t(key: MessageKey, parameters: Record<string, unknown> = {}): string {
  return messages[key].replace(/\{\{(p\d+)\}\}/g, (_match, name: string) => {
    if (!Object.hasOwn(parameters, name)) throw Error(`Missing message parameter: ${key}/${name}`);
    return String(parameters[name]);
  });
}
