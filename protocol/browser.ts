// The browser build injects validators precompiled from the same schemas; semantic validation stays canonical.
export * from "./src/contracts.js";
export * from "./src/contracts-r6.js";
export function assetUrl(path: string): URL {
  if (!/^(fixtures|docs\/contracts)\/[a-zA-Z0-9/_.-]+$/.test(path) || path.includes("..")) {
    throw new Error("Invalid contract asset path");
  }
  const resource = `../${path}`;
  return new URL(resource, import.meta.url);
}
