import { readFileSync, writeFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { checkDevelopmentPolicy, validateWorkflow, validateGeneratorScripts } from "../scripts/check-development-policy.js";
import type { DevelopmentPolicy, Workflow } from "../scripts/check-development-policy.js";

const root = resolve(import.meta.dirname, "..");
const policy = JSON.parse(readFileSync(resolve(root, ".github/development-checks.json"), "utf8")) as DevelopmentPolicy;
const windows = policy.workflows.find(entry => entry.file.endsWith("windows-desktop.yml"))!;
const load = () => parse(readFileSync(resolve(root, windows.file), "utf8")) as Workflow;
const scripts = (JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
const palette = policy.generators.find(generator => generator.id === "ui-palette-and-brand-wiring")!;

function paletteFixture(): string {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-palette-inputs-"));
  const files = new Set([...palette.outputs, "docs/brand/ui-palette.json", "scripts/build-ui-palette.mjs", "scripts/wire-brand-entrypoints.mjs", "anyvia-site/assets/brand/anyvia/A-small-color.svg", "anyvia-site/assets/brand/anyvia/A-small-reverse.svg", "anyvia-site/assets/brand/anyvia-mark.svg", "anyvia-site/ui-components.css", "apps/web/public/favicon.svg", "web/icons/icon.svg", ...["favicon.svg", "favicon-32.png", "apple-touch-icon.png", "og.png"].map(file => "anyvia-site/assets/" + file)]);
  for (const manifest of ["web/manifest.webmanifest", "apps/web/legacy/manifest.webmanifest"]) {
    const value = JSON.parse(readFileSync(resolve(root, manifest), "utf8")) as { icons: Array<{ src: string }> };
    for (const icon of value.icons) files.add(manifest.replace("/manifest.webmanifest", icon.src.split("?")[0]!));
  }
  for (const file of files) { const destination = join(directory, file); mkdirSync(dirname(destination), { recursive: true }); cpSync(resolve(root, file), destination); }
  return directory;
}
function paletteSnapshot(directory: string): Record<string, string> {
  const result: Record<string, string> = {};
  const visit = (relative: string): void => {
    for (const entry of readdirSync(join(directory, relative), { withFileTypes: true })) {
      const file = join(relative, entry.name);
      if (entry.isDirectory()) visit(file); else result[file] = createHash("sha256").update(readFileSync(join(directory, file))).digest("hex");
    }
  };
  visit(""); return result;
}
const paletteRun = (directory: string, script: string, check = true) => spawnSync(process.execPath, [join(directory, "scripts", script), ...(check ? ["--check"] : [])], { cwd: directory, encoding: "utf8", timeout: 30_000 });

describe("registered development gates", () => {
  it("requires both read-only palette checks before any nested gate build", () => {
    expect(palette).toBeDefined(); expect(validateGeneratorScripts(palette, scripts)).toEqual([]);
    const missing = { ...scripts, gate: scripts.gate!.replace("pnpm check:ui-palette && ", "") };
    expect(validateGeneratorScripts(palette, missing).some(error => error.includes("before generation"))).toBe(true);
    const late = { ...missing, gate: missing.gate + " && pnpm check:ui-palette" };
    expect(validateGeneratorScripts(palette, late).some(error => error.includes("before generation"))).toBe(true);
    expect(validateGeneratorScripts(palette, { ...scripts, "check:ui-palette": "node scripts/build-ui-palette.mjs --check" }).some(error => error.includes("commands changed"))).toBe(true);
  });
  it("rejects a missing or late palette CI check before the build", () => {
    const entry = policy.workflows.find(value => value.file.endsWith("public-checks.yml"))!;
    const workflow = parse(readFileSync(resolve(root, entry.file), "utf8")) as Workflow;
    const steps = workflow.jobs!["contracts-gateway-web"]!.steps!, index = steps.findIndex(step => step.run === palette.check);
    const step = steps.splice(index, 1)[0]!;
    expect(validateWorkflow(entry, policy.commonInputs, workflow).some(error => error.includes("missing command"))).toBe(true);
    steps.push(step); expect(validateWorkflow(entry, policy.commonInputs, workflow).some(error => error.includes("prerequisite order"))).toBe(true);
  });
  it("detects submitted palette output drift without repairing any fixture bytes", () => {
    const directory = paletteFixture();
    try {
      const before = paletteSnapshot(directory); expect(paletteRun(directory, "build-ui-palette.mjs").status).toBe(0); expect(paletteSnapshot(directory)).toEqual(before);
      const file = join(directory, "apps/web/src/shared/ui-palette.generated.css"); writeFileSync(file, readFileSync(file, "utf8") + "/* intentional drift */\n");
      const drifted = paletteSnapshot(directory), rejected = paletteRun(directory, "build-ui-palette.mjs");
      expect(rejected.status).not.toBe(0); expect(rejected.stderr).toContain("UI palette drift"); expect(paletteSnapshot(directory)).toEqual(drifted);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
  it("detects changed wiring input hashes read-only, then verifies explicit generation", () => {
    const directory = paletteFixture();
    try {
      const before = paletteSnapshot(directory); expect(paletteRun(directory, "wire-brand-entrypoints.mjs").status).toBe(0); expect(paletteSnapshot(directory)).toEqual(before);
      const file = join(directory, "anyvia-site/assets/brand/anyvia/A-small-color.svg"); writeFileSync(file, readFileSync(file, "utf8") + "\n<!-- bounded synthetic changed input -->\n");
      const changed = paletteSnapshot(directory), rejected = paletteRun(directory, "wire-brand-entrypoints.mjs");
      expect(rejected.status).not.toBe(0); expect(rejected.stderr).toContain("Brand entrypoint drift"); expect(paletteSnapshot(directory)).toEqual(changed);
      expect(paletteRun(directory, "wire-brand-entrypoints.mjs", false).status).toBe(0);
      const expected = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
      expect(readFileSync(join(directory, "anyvia-site/index.html"), "utf8")).toContain("A-small-color.svg?v=" + expected);
      const generated = paletteSnapshot(directory); expect(paletteRun(directory, "wire-brand-entrypoints.mjs").status).toBe(0); expect(paletteSnapshot(directory)).toEqual(generated);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
  it('requires new jobs and run commands to join the shared registry', () => {
    const workflow = load(); workflow.jobs!.unexpected = { 'runs-on': 'windows-2025', steps: [] };
    workflow.jobs!['windows-x64']!.steps!.push({ run: 'echo unregistered' });
    const errors = validateWorkflow(windows, policy.commonInputs, workflow);
    expect(errors.some(error => error.includes('Unregistered job'))).toBe(true);
    expect(errors.some(error => error.includes('unregistered command'))).toBe(true);
  });
  it.each(['workflow', 'job'])("rejects an inherited %s working directory", target => {
    const workflow = load();
    if (target === 'workflow') workflow.defaults = { run: { 'working-directory': '../another-checkout' } };
    else workflow.jobs!['windows-x64']!.defaults = { run: { 'working-directory': '../another-checkout' } };
    expect(validateWorkflow(windows, policy.commonInputs, workflow).some(error => error.includes('working-directory default'))).toBe(true);
  });
  it("keeps the current registered inputs and executable entrypoints", () => {
    expect(checkDevelopmentPolicy(root)).toEqual([]);
  });
  it.each([".node-version", "patches/**", "apps/agent-host/**", "pnpm-lock.yaml"])("rejects omitted Windows input %s", input => {
    const workflow = load();
    workflow.on!.pull_request!.paths = workflow.on!.pull_request!.paths!.filter(path => path !== input);
    expect(validateWorkflow(windows, policy.commonInputs, workflow).some(error => error.includes(`missing input ${input}`))).toBe(true);
  });
  it("does not mistake delivery smoke for the Windows browser suite", () => {
    const workflow = load();
    const job = workflow.jobs!["windows-x64"]!;
    job.steps = job.steps!.filter(step => step.run !== "python scripts/r6-isolated.py pnpm test:browser");
    expect(validateWorkflow(windows, policy.commonInputs, workflow).some(error => error.includes("missing command python scripts/r6-isolated.py pnpm test:browser"))).toBe(true);
  });
  it("rejects checking generated assets only after a build repaired them", () => {
    const workflow = load();
    const steps = workflow.jobs!["windows-x64"]!.steps!;
    const index = steps.findIndex(step => step.run?.includes("--windows --check"));
    steps.push(...steps.splice(index, 1));
    expect(validateWorkflow(windows, policy.commonInputs, workflow).some(error => error.includes("prerequisite order"))).toBe(true);
  });
  it("rejects ignored browser failures and duplicated runtime versions", () => {
    const workflow = load();
    const steps = workflow.jobs!["windows-x64"]!.steps!;
    steps.find(step => step.run === "python scripts/r6-isolated.py pnpm test:browser")!["continue-on-error"] = true;
    steps.find(step => step.uses?.startsWith("actions/setup-node@"))!.with = { "node-version": "22.23.4" };
    const errors = validateWorkflow(windows, policy.commonInputs, workflow);
    expect(errors.some(error => error.includes("failures may be ignored"))).toBe(true);
    expect(errors.some(error => error.includes("runtime must use"))).toBe(true);
  });
  it("rejects an unregistered negative trigger even when all positive paths remain", () => {
    const workflow = load();
    workflow.on!.pull_request!.paths!.push("!patches/**");
    expect(validateWorkflow(windows, policy.commonInputs, workflow).some(error => error.includes("negative paths"))).toBe(true);
  });
  it.each(["job", "step"])("rejects a disabled %s even when the browser command remains", target => {
    const workflow = load();
    const job = workflow.jobs!["windows-x64"]!;
    if (target === "job") job.if = false;
    else job.steps!.find(step => step.run === "python scripts/r6-isolated.py pnpm test:browser")!.if = false;
    expect(validateWorkflow(windows, policy.commonInputs, workflow).some(error => error.includes("condition"))).toBe(true);
  });
  it("rejects removing the actual multi-device acceptance command while retaining build", () => {
    const entry = policy.workflows.find(value => value.file.endsWith("multi-device-cloud.yml"))!;
    const workflow = parse(readFileSync(resolve(root, entry.file), "utf8")) as Workflow;
    const job = workflow.jobs!["local-conformance"]!;
    job.steps = job.steps!.filter(step => !step.run?.startsWith("pnpm test:multi-device "));
    expect(validateWorkflow(entry, policy.commonInputs, workflow).some(error => error.includes("missing command pnpm test:multi-device"))).toBe(true);
  });
});
