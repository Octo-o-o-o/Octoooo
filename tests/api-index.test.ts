import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { expect, it } from "vitest";
import { apiDocuments } from "../scripts/api-index.js";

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
