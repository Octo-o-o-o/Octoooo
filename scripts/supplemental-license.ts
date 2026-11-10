import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface SupplementalLicense { file: string; sha256: string; source: string }

/** Preserve the package's own notice and append any pinned bundled-component notice. */
export function appendSupplementalLicense(existing: string, notice: SupplementalLicense | undefined, directory: string): string {
  if (!notice) return existing;
  const bytes = readFileSync(join(directory, notice.file));
  if (createHash("sha256").update(bytes).digest("hex") !== notice.sha256) throw new Error("Third-party notice snapshot drift");
  return `${existing}${existing ? "\n" : ""}Upstream license notice: ${notice.source}\n${bytes.toString("utf8")}`;
}
