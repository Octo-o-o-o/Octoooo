import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { mkdtempSync } from "../src/test-support/temp-directory.js";

if(process.platform === "win32") {
  // Only fixture creation is adapted. chmod/stat, permission assertions and
  // negative-path tests retain their actual Windows behavior.
  fs.mkdtempSync = mkdtempSync as typeof fs.mkdtempSync;
  syncBuiltinESMExports();
}
