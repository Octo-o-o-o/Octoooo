import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";

interface JobPolicy { id: string; platform: string; commands: string[]; ordered: string[]; conditions?: Record<string, string>; nodeRuntime?: boolean; workingDirectories?: Record<string, string>; matrix?: Record<string, string[]> }
export interface WorkflowPolicy { file: string; events: string[]; filtered: boolean; inputs: string[]; jobs: JobPolicy[]; commonInputs?: boolean }
export interface GeneratorPolicy {
  id: string; authority: string; outputs: string[]; check: string; workflow: string; job: string;
  scriptOrder?: { entrypoints: string[]; checkScript: string; generateScript: string; checkCommands: string[] };
}
export interface DevelopmentPolicy {
  version: number;
  commonInputs: string[];
  workflows: WorkflowPolicy[];
  generators: GeneratorPolicy[];
}
export interface Workflow {
  defaults?: { run?: { "working-directory"?: string } };
  on?: Record<string, { paths?: string[]; "paths-ignore"?: string[] } | null>;
  jobs?: Record<string, {
    "runs-on"?: string;
    "continue-on-error"?: unknown;
    if?: unknown;
    strategy?: { matrix?: Record<string, string[]> };
    defaults?: { run?: { "working-directory"?: string } };
    steps?: Array<{ run?: string; uses?: string; if?: unknown; "working-directory"?: string; "continue-on-error"?: unknown; with?: Record<string, unknown> }>;
  }>;
}
const normalize = (command: string) => command.replace(/\s+/g, " ").trim();

/** Follow only literal pnpm script calls; no shell text is evaluated. */
export function validateGeneratorScripts(generator: GeneratorPolicy, scripts: Record<string, string>): string[] {
  const rule = generator.scriptOrder; if (!rule) return [];
  const errors: string[] = [];
  if (normalize(scripts[rule.checkScript] ?? "") !== rule.checkCommands.map(normalize).join(" && ")) errors.push(`${generator.id}: read-only check commands changed`);
  const expand = (script: string, ancestors: string[]): string[] => {
    if (!scripts[script] || ancestors.includes(script)) { errors.push(`${generator.id}: missing or cyclic script ${script}`); return []; }
    return [script, ...scripts[script]!.split(/\s*&&\s*/u).flatMap(command => {
      const called = /^pnpm(?: run)? ([\w:-]+)$/u.exec(command.trim())?.[1];
      return called && scripts[called] ? expand(called, [...ancestors, script]) : [];
    })];
  };
  for (const entrypoint of rule.entrypoints) {
    const order = expand(entrypoint, []), check = order.indexOf(rule.checkScript), generate = order.indexOf(rule.generateScript);
    if (check < 0 || generate < 0 || check >= generate) errors.push(`${generator.id}: ${entrypoint} must check submitted bytes before generation`);
  }
  return errors;
}

// Checks declared entrypoints, not the remote result, branch protection or every
// conditional skip inside a test. Mutations of this policy require review too.
export function validateWorkflow(policy: WorkflowPolicy, commonInputs: string[], workflow: Workflow): string[] {
  const errors: string[] = [];
  if (workflow.defaults?.run?.["working-directory"] !== undefined) errors.push('Unregistered workflow working-directory default');
  if (Array.isArray(workflow.on)) workflow = { ...workflow, on: Object.fromEntries(workflow.on.map(event => [event, null])) };
  for (const id of Object.keys(workflow.jobs ?? {})) if (!policy.jobs.some(job => job.id === id)) errors.push(`Unregistered job ${id}`);
  for (const event of policy.events) {
    if (!workflow.on || !Object.hasOwn(workflow.on, event)) { errors.push(`Missing event ${event}`); continue; }
    const trigger = workflow.on[event];
    if (trigger?.["paths-ignore"]?.length) errors.push(`${event}: unexpected paths-ignore`);
    if (policy.filtered) {
      const paths = trigger?.paths ?? [];
      for (const path of [...(policy.commonInputs === false ? [] : commonInputs), ...policy.inputs, policy.file]) {
        if (!paths.includes(path)) errors.push(`${event}: missing input ${path}`);
      }
      if (paths.some(path => path.startsWith("!"))) errors.push(`${event}: negative paths need explicit review`);
    } else if (trigger?.paths) errors.push(`${event}: expected unfiltered checks`);
  }
  for (const jobPolicy of policy.jobs) {
    const job = workflow.jobs?.[jobPolicy.id];
    if (!job) { errors.push(`Missing job ${jobPolicy.id}`); continue; }
    if (job.defaults?.run?.["working-directory"] !== undefined) errors.push(`${jobPolicy.id}: unregistered working-directory default`);
    if (job["runs-on"] !== jobPolicy.platform) errors.push(`${jobPolicy.id}: platform changed`);
    if (jobPolicy.matrix && JSON.stringify(job.strategy?.matrix) !== JSON.stringify(jobPolicy.matrix)) errors.push(`${jobPolicy.id}: platform matrix changed`);
    if (job.if !== undefined) errors.push(`${jobPolicy.id}: unregistered job condition`);
    if (job["continue-on-error"] !== undefined && job["continue-on-error"] !== false) errors.push(`${jobPolicy.id}: failures may be ignored`);
    const steps = job.steps ?? [];
    const commands = steps.map(step => normalize(step.run ?? ""));
    for (const command of commands.filter(Boolean)) if (!jobPolicy.commands.some(value => normalize(value) === command)) errors.push(`${jobPolicy.id}: unregistered command ${command}`);
    for (const command of jobPolicy.commands) {
      const index = commands.indexOf(normalize(command));
      if (index < 0) errors.push(`${jobPolicy.id}: missing command ${command}`);
      else {
        if (steps[index]?.["continue-on-error"] !== undefined && steps[index]?.["continue-on-error"] !== false) errors.push(`${jobPolicy.id}: command failures may be ignored ${command}`);
        // Compare approved expressions literally; do not pretend to evaluate GHA.
        if (steps[index]?.if !== jobPolicy.conditions?.[command]) errors.push(`${jobPolicy.id}: unregistered command condition ${command}`);
        if (steps[index]?.["working-directory"] !== jobPolicy.workingDirectories?.[command]) errors.push(`${jobPolicy.id}: working directory changed ${command}`);
      }
    }
    let previous = -1;
    for (const command of jobPolicy.ordered) {
      const index = commands.indexOf(normalize(command));
      if (index <= previous) errors.push(`${jobPolicy.id}: prerequisite order changed ${command}`);
      previous = index;
    }
    const setup = steps.filter(step => step.uses?.startsWith("actions/setup-node@"));
    if (jobPolicy.nodeRuntime !== false && (!setup.length || setup.some(step => step.with?.["node-version-file"] !== ".node-version" || step.with?.["node-version"] !== undefined))) errors.push(`${jobPolicy.id}: runtime must use .node-version`);
  }
  return errors;
}

export function checkDevelopmentPolicy(root: string): string[] {
  const policy = JSON.parse(readFileSync(resolve(root, ".github/development-checks.json"), "utf8")) as DevelopmentPolicy;
  const errors = policy.version === 1 ? [] : ["Unsupported development policy version"];
  const files = readdirSync(resolve(root, '.github/workflows')).filter(file => /\.ya?ml$/.test(file));
  for (const file of files) if (!policy.workflows.some(entry => entry.file === '.github/workflows/' + file)) errors.push('Unregistered workflow: ' + file);
  for (const entry of policy.workflows) {
    const workflow = parse(readFileSync(resolve(root, entry.file), "utf8")) as Workflow;
    errors.push(...validateWorkflow(entry, policy.commonInputs, workflow).map(error => `${entry.file}: ${error}`));
  }
  for (const generator of policy.generators) {
    const job = policy.workflows.find(entry => entry.file === generator.workflow)?.jobs.find(entry => entry.id === generator.job);
    if (!job?.commands.includes(generator.check)) errors.push(`${generator.id}: generator check is not registered in its CI job`);
    for (const file of [generator.authority, ...generator.outputs]) {
      try { readFileSync(resolve(root, file)); } catch { errors.push(`${generator.id}: missing file ${file}`); }
    }
    const scripts = (JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
    errors.push(...validateGeneratorScripts(generator, scripts));
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const errors = checkDevelopmentPolicy(resolve(import.meta.dirname, ".."));
  if (errors.length) { console.error(errors.join("\n")); process.exitCode = 1; }
  else console.log("Registered development inputs, CI entrypoints and generator checks are consistent; remote results are not asserted.");
}
