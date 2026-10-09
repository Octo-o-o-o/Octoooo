import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
// Repository launchers and imports retain their old paths, while executable code
// stays inside the package that owns its dependencies (notably Fastify).
// isEntrypoint already recognizes the legacy path, so do not rewrite argv or
// invoke main again here. Standalone installers use build-delivery's bundle.
function writeCompatibilityDirectory(source, destination) {
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const input = resolve(source, entry.name);
    const output = resolve(destination, entry.name);
    if (entry.isDirectory()) {
      writeCompatibilityDirectory(input, output);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      const target = relative(dirname(output), input).split(sep).join("/");
      const sourceText = readFileSync(input, "utf8");
      const hashbang = sourceText.startsWith("#!") ? `${sourceText.split(/\r?\n/u)[0]}\n` : "";
      writeFileSync(output, `${hashbang}// Generated compatibility facade; implementation belongs to @anyvia/gateway.\nexport * from ${JSON.stringify(target.startsWith(".") ? target : `./${target}`)};\n`);
    } else if (entry.isFile()) {
      copyFileSync(input, output);
    }
  }
}
writeCompatibilityDirectory(resolve(root, "apps/gateway/dist"), resolve(root, "dist"));
