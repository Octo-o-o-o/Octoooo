import { t } from "./i18n.js";
export function gatewayEndpoint(value: string): string {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error(t("shared.endpoint.message001"));
  return url.origin;
}
