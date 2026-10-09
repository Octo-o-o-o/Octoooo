import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { expect, it } from "vitest";
import { apiDocuments } from "../scripts/api-index.js";

it("UPGRADE.T01.426 canonical schema hashes match committed LF bytes and reject CRLF", () => {
  const source = resolve(import.meta.dirname, ".."), root = mkdtempSync(resolve(tmpdir(), "anyvia-schema-lf-"));
  try {
    const index = apiDocuments(source)["contract-index.json"] as { schemas: { schema: string; consumers: string[]; inlineFixtureTests: string[] }[] };
    const entry = index.schemas.find(item => item.schema === "../contracts/owner/personal-vault.schema.json")!;
    const relative = "protocol/docs/contracts/owner/personal-vault.schema.json";
    for (const path of ["docs/api-entrypoints.json", relative, ...entry.consumers, ...entry.inlineFixtureTests]) {
      const target = resolve(root, path); mkdirSync(dirname(target), { recursive: true }); copyFileSync(resolve(source, path), target);
    }
    const path = resolve(root, relative), lf = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
    writeFileSync(path, lf);
    expect(apiDocuments(root)["contract-index.json"]).toMatchObject({ schemas: [{ sha256: createHash("sha256").update(lf).digest("hex") }] });
    writeFileSync(path, lf.replaceAll("\n", "\r\n"));
    expect(() => apiDocuments(root)).toThrow("Canonical schema must use LF line endings");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("packages deterministic HTTP/WS indices with resolvable canonical and operation references", () => {
  const root = resolve(import.meta.dirname, "..");
  for (const [name, document] of Object.entries(apiDocuments(root))) {
    const filename = resolve(root, "protocol/docs/api", name);
    expect(readFileSync(filename, "utf8")).toBe(JSON.stringify(document, null, 2) + "\n");
    function check(value: unknown): void {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) { value.forEach(check); return; }
      const record = value as Record<string, unknown>;
      if (typeof record.$ref === "string") {
        if (record.$ref.startsWith("#/")) {
          let target: unknown = document;
          for (const key of record.$ref.slice(2).split("/")) target = (target as Record<string, unknown>)[key.replaceAll("~1", "/").replaceAll("~0", "~")];
          expect(target, record.$ref).toBeDefined();
        } else {
          const schema = JSON.parse(readFileSync(resolve(dirname(filename), record.$ref), "utf8")) as { $id?: string };
          expect(schema.$id).toMatch(/^urn:octoooo:schema:/);
        }
      }
      Object.values(record).forEach(check);
    }
    check(document);
  }
});
