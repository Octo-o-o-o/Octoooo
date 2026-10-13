/** Temporary source/compiled path bridge while legacy launchers retire. */
export function compatibilityResourceUrl(url: string): string {
  return url.replace("/apps/gateway/src/", "/src/").replace("/apps/gateway/dist/", "/dist/");
}
export function isEntrypoint(url: string): boolean {
  if (!process.argv[1]) return false;
  const invoked = new URL(process.argv[1], "file:").href;
  return invoked === url || invoked === compatibilityResourceUrl(url);
}
