/** Temporary source/compiled path bridge while legacy launchers retire. */
import { pathToFileURL } from "node:url";

export function compatibilityResourceUrl(url: string): string {
  return url.replace("/apps/gateway/src/", "/src/").replace("/apps/gateway/dist/", "/dist/");
}
export function isEntrypoint(url: string): boolean {
  if (!process.argv[1]) return false;
  const invoked = pathToFileURL(process.argv[1]).href;
  return invoked === url || invoked === compatibilityResourceUrl(url);
}
