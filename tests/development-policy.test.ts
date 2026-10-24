import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { checkDevelopmentPolicy, validateWorkflow } from "../scripts/check-development-policy.js";
import type { DevelopmentPolicy, Workflow } from "../scripts/check-development-policy.js";

const root = resolve(import.meta.dirname, "..");
const policy = JSON.parse(readFileSync(resolve(root, ".github/development-checks.json"), "utf8")) as DevelopmentPolicy;
const windows = policy.workflows.find(entry => entry.file.endsWith("windows-desktop.yml"))!;
const load = () => parse(readFileSync(resolve(root, windows.file), "utf8")) as Workflow;

describe("registered development gates", () => {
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
