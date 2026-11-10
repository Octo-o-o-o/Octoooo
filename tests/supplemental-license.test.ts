import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { appendSupplementalLicense, type SupplementalLicense } from "../scripts/supplemental-license.js";

it("keeps the package notice, adds its pinned bundled notice, and rejects drift", () => {
  const directory = "docs/third-party-licenses";
  const index = JSON.parse(readFileSync(`${directory}/index.json`, "utf8")) as Record<string, SupplementalLicense>;
  const notice = index["qrcode.react@4.2.0"]!;
  const result = appendSupplementalLicense("ISC package notice", notice, directory);
  expect(result).toContain("ISC package notice");
  expect(result).toContain("Copyright © 2022 Project Nayuki");
  expect(result).toContain("Permission is hereby granted");
  expect(() => appendSupplementalLicense("ISC package notice", { ...notice, sha256: "0".repeat(64) }, directory)).toThrow("snapshot drift");
  expect(appendSupplementalLicense("existing", undefined, directory)).toBe("existing");
});
