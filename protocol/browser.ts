// The pack builder replaces only Node resource loading; validation stays in the canonical sources.
export * from "../src/contracts.js";
export * from "../src/contracts-r6.js";
export function assetUrl(path: string): URL {
  if (!/^(fixtures|docs\/contracts)\/[a-zA-Z0-9/_.-]+$/.test(path) || path.includes("..")) {
    throw new Error("Invalid contract asset path");
  }
  return new URL(`../${path}`, import.meta.url);
}
