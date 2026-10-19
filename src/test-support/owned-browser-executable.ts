import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** Resolve the same pinned headless browser used by Playwright's headless
 * tests. Keep spawning it directly so the crash test retains its actual PID
 * and persistent profile. No browser process is discovered or adopted. */
export function ownedHeadlessChromium():string{
 const require=createRequire(import.meta.url),playwrightRequire=createRequire(require.resolve("playwright/package.json"));
 const root=dirname(playwrightRequire.resolve("playwright-core/package.json"));
 // Playwright 1.64 packages its registry in coreBundle. This test-only adapter
 // fails if that pinned layout changes, instead of choosing another browser.
 const core=playwrightRequire(join(root,"lib/coreBundle.js")) as {registry:{registry:{findExecutable(name:string):{executablePathOrDie(language:string):string}}}};
 return core.registry.registry.findExecutable("chromium-headless-shell").executablePathOrDie("javascript");
}
