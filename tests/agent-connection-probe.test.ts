import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/agent-connection-probe.mjs");
const privateRelative = "docs/private/2026-08-31-agent-connection-t0";

interface TestContinuityEvidence {
  kind: string;
  named_evidence: boolean;
  original_process_active: boolean;
  process_exited_before_resume: boolean;
  same_persistent_id: boolean;
  official_interface: boolean;
  evidence_ref: string | null;
}

interface TestInspectCommand {
  type: string;
  status: string;
  exit_code: number | null;
  reason: string | null;
}

interface TestInspectEvidence {
  ref: string;
  status: string;
  commands: TestInspectCommand[];
}

interface TestMatrixRow {
  product: "codex" | "claude";
  mode: string;
  version: string | null;
  host_alias: string;
  account_access: string;
  official_sources: string[];
  checked_at: string;
  candidate_capabilities: string[];
  confirmed_capability: string | null;
  evidence_tier: string;
  status: string;
  blocking_reasons: string[];
  next_verification: string;
  continuity_evidence: TestContinuityEvidence;
  inspect_evidence: TestInspectEvidence | null;
  inspect_not_run_reason: string | null;
}

interface TestMatrix {
  schema_version: string;
  generated_at: string;
  preparation_gate: string;
  readiness_gate: string;
  t0_connection_status: string;
  rows: TestMatrixRow[];
}

function createWorkspace() {
  const root = mkdtempSync(join(tmpdir(), "octoooo-agent-probe-"));
  const privateDirectory = join(root, privateRelative);
  mkdirSync(privateDirectory, { recursive: true, mode: 0o700 });
  return { root, privateDirectory };
}

function createStub(directory: string, name: string, source: string) {
  const path = join(directory, process.platform === "win32" ? name+".exe" : name);
  writeFileSync(path, `#!/usr/bin/env node\n${source}\n`, { mode: 0o755 });
  chmodSync(path, 0o755);
  return path;
}

function runProbe(args: string[], cwd: string, pathPrefix?: string | null) {
  const env = { ...process.env };
  if (pathPrefix === null) {
    env.PATH = "";
  } else if (pathPrefix !== undefined) {
    env.PATH = `${pathPrefix}${delimiter}${process.env.PATH ?? ""}`;
  }
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    env,
    encoding: "utf8",
  });
}

function codexStub(logPath: string, behavior = "normal") {
  return `
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, delimiter } from "node:path";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ args, env: Object.keys(process.env).sort() }) + "\\n");
if (${JSON.stringify(behavior)} === "timeout" && args[0] === "--version") {
  setTimeout(() => {}, 4000);
} else if (${JSON.stringify(behavior)} === "failure" && args[0] === "--version") {
  process.stderr.write("failure detail with secret-token-should-not-escape\\n");
  process.exitCode = 23;
} else if (args.length === 1 && args[0] === "--version") {
  process.stdout.write("codex-cli 9.9.9\\n");
} else if (args.length === 1 && args[0] === "--help") {
  process.stdout.write("Commands: exec app-server resume fork\\n");
} else if (args[0] === "app-server" && args[1] === "--help") {
  process.stdout.write("generate-json-schema\\n");
} else if (args[0] === "app-server" && args[1] === "generate-json-schema" && args[2] === "--help") {
  process.stdout.write("--out <DIR>\\n");
} else if (args[0] === "app-server" && args[1] === "generate-json-schema") {
  const out = args[args.indexOf("--out") + 1];
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "schema.json"), "{}\\n");
} else {
  process.exitCode = 31;
}
`;
}

function claudeStub(logPath: string) {
  return `
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ args, env: Object.keys(process.env).sort() }) + "\\n");
if (args.length === 1 && args[0] === "--version") {
  process.stdout.write("9.8.7 (Claude Code)\\n");
} else if (args.length === 1 && args[0] === "--help") {
  process.stdout.write("--resume\\n--remote-control\\nCommands:\\n");
} else {
  process.exitCode = 31;
}
`;
}

function baseRow(
  product: "codex" | "claude",
  mode: string,
  capabilities: string[],
  evidenceTier: string,
  inspectEvidence: object | null,
): TestMatrixRow {
  return {
    product,
    mode,
    version: null,
    host_alias: `${product}-host-unknown`,
    account_access: "not-checked",
    official_sources:
      product === "codex"
        ? ["https://developers.openai.com/codex/cli/"]
        : ["https://code.claude.com/docs/en/agent-sdk/overview"],
    checked_at: "2026-08-31",
    candidate_capabilities: capabilities,
    confirmed_capability: null,
    evidence_tier: evidenceTier,
    status: "unverified",
    blocking_reasons: ["未获准创建或读取具名原会话；当前只有离线或只读检查"],
    next_verification: "经 owner 一次性授权后，绑定一个具名源会话并记录连续性证据",
    continuity_evidence: {
      kind: "none",
      named_evidence: false,
      original_process_active: false,
      process_exited_before_resume: false,
      same_persistent_id: false,
      official_interface: false,
      evidence_ref: null,
    },
    inspect_evidence: inspectEvidence as TestInspectEvidence | null,
    inspect_not_run_reason:
      inspectEvidence === null ? "该模式没有可安全复用的本地 CLI 检查" : null,
  };
}

function inspectEvidence(product: "codex" | "claude"): TestInspectEvidence {
  const commands =
    product === "codex"
      ? [
          { type: "version", status: "passed", exit_code: 0, reason: null },
          { type: "help", status: "passed", exit_code: 0, reason: null },
          { type: "app-server-help", status: "passed", exit_code: 0, reason: null },
          { type: "app-server-schema-help", status: "passed", exit_code: 0, reason: null },
          { type: "app-server-schema", status: "passed", exit_code: 0, reason: null },
        ]
      : [{ type: "version", status: "passed", exit_code: 0, reason: null }, { type: "help", status: "passed", exit_code: 0, reason: null }];
  return {
    ref: `private-inspect:${product}-inspect.local.json`,
    status: "passed",
    commands,
  };
}

function honestMatrix(): TestMatrix {
  return {
    schema_version: "1.0.0",
    generated_at: "2026-08-31",
    preparation_gate: "PASS",
    readiness_gate: "A0_BROWSER_MATRIX_GREEN_FINAL_SOFTWARE_GATE_PENDING",
    t0_connection_status: "NOT_VERIFIED",
    rows: [
      { ...baseRow("codex", "codex-cli-exec", ["observe", "unavailable"], "exists", inspectEvidence("codex")), version: "9.9.9" },
      { ...baseRow("codex", "codex-tui", ["observe", "official-handoff", "unavailable"], "exists", inspectEvidence("codex")), version: "9.9.9" },
      { ...baseRow("codex", "codex-app-server", ["observe", "resume-idle", "live-control", "unavailable"], "upstream-declared-support", inspectEvidence("codex")), version: "9.9.9" },
      baseRow("codex", "codex-desktop", ["official-handoff", "observe", "unavailable"], "upstream-declared-support", null),
      { ...baseRow("claude", "claude-cli-hooks", ["observe", "unavailable"], "exists", inspectEvidence("claude")), version: "9.8.7" },
      baseRow("claude", "claude-agent-sdk", ["resume-idle", "observe", "unavailable"], "upstream-declared-support", null),
      baseRow("claude", "claude-remote-control", ["official-handoff", "observe", "unavailable"], "upstream-declared-support", null),
    ],
  };
}

function setVerifiedRow(
  row: TestMatrixRow,
  capability: string,
  continuityOverrides: Partial<TestContinuityEvidence> = {},
) {
  row.candidate_capabilities = [capability];
  row.confirmed_capability = capability;
  row.evidence_tier = capability === "live-control" ? "end-to-end-passed" : "project-integration-build-passed";
  row.status = "verified";
  row.blocking_reasons = [];
  row.continuity_evidence = {
    kind: capability === "live-control" ? "user-session" : "probe-session",
    named_evidence: true,
    original_process_active: capability === "live-control",
    process_exited_before_resume: capability === "resume-idle",
    same_persistent_id: true,
    official_interface: true,
    evidence_ref: `private:${capability}`,
    ...continuityOverrides,
  };
}

function setNestedReason(row: TestMatrixRow, reason: string) {
  const evidence = row.inspect_evidence!;
  evidence.status = "unverified";
  evidence.commands[0] = {
    type: "version",
    status: "unverified",
    exit_code: 0,
    reason,
  };
}

function inspectFailureSummary(record: {
  agent: string;
  checks: Array<{ command_type: string; status: string; reason: string | null }>;
}) {
  return {
    agent: record.agent,
    checks: record.checks.map(({ command_type, status, reason }) => ({
      command: command_type,
      status,
      reason,
    })),
  };
}

type PublicTextMutation = (matrix: TestMatrix, value: string) => void;

const CROSS_FIELD_PLACEMENTS: Array<[string, PublicTextMutation]> = [
  ["ordinary text", (matrix, value) => { matrix.rows[0]!.next_verification = value; }],
  ["array item", (matrix, value) => { matrix.rows[0]!.blocking_reasons = [value]; }],
  ["nested command reason", (matrix, value) => { setNestedReason(matrix.rows[0]!, value); }],
  ["reference", (matrix, value) => { matrix.rows[0]!.continuity_evidence.evidence_ref = "private:" + value; }],
];

const JSON_SENSITIVE_CROSS_CASES: Array<[string, string]> = [
  ["session_id snake case", '{"session_id":"alpha"}'],
  ["session_id Unicode escaped", String.raw`{"\u0073\u0065\u0073\u0073\u0069\u006f\u006e_\u0069\u0064":"alpha"}`],
  ["session_id percent encoded", "%7B%22session_id%22%3A%22alpha%22%7D"],
  ["session_id nested percent encoded", "%257B%2522session_id%2522%253A%2522alpha%2522%257D"],
  ["threadId camel case", '{"threadId":"alpha"}'],
  ["CONVERSATION-ID upper kebab case", '{"CONVERSATION-ID":"alpha"}'],
  ["requests_id plural alias", '{"requests_id":"alpha"}'],
  ["idRun prefix form", '{"idRun":"alpha"}'],
  ["auth[token] bracket key", '{"auth[token]":"secret"}'],
  ["auth[token] Unicode escaped", String.raw`{"\u0061\u0075\u0074\u0068[\u0074\u006f\u006b\u0065\u006e]":"secret"}`],
  ["auth[token] percent encoded", "%7B%22auth%5Btoken%5D%22%3A%22secret%22%7D"],
  ["auth[token] mixed nested encoding", String.raw`%7B%22%5Cu0061%5Cu0075%5Cu0074%5Cu0068%5B%5Cu0074%5Cu006f%5Cu006b%5Cu0065%5Cu006e%5D%22%3A%22secret%22%7D`],
  ["api_key family", '{"api_key":"secret"}'],
  ["refreshToken camel case", '{"refreshToken":"secret"}'],
  ["access_token family", '{"access_token":"secret"}'],
  ["PASSWORD upper case", '{"PASSWORD":"secret"}'],
];

const URL_SENSITIVE_CROSS_CASES: Array<[string, string]> = [
  ["query session_id", "https://example.com/docs?session_id=alpha"],
  ["query ThreadId upper camel case", "https://docs.example.net/docs?ThreadId=alpha"],
  ["query conversation_id percent key", "https://support.example.org/docs?conversation%5Fid=alpha"],
  ["query request-id kebab case", "https://reference.example.com/docs?request-id=alpha"],
  ["query runs_id plural alias", "https://guide.example.net/docs?runs_id=alpha"],
  ["query auth[token] bracket key", "https://example.com/docs?auth%5Btoken%5D=secret"],
  ["query auth(token) nested encoding", "https://docs.example.net/docs?auth%2528token%2529=secret"],
  ["query apiKey camel case", "https://support.example.org/docs?apiKey=secret"],
  ["query refresh_token percent key", "https://reference.example.com/docs?refresh%5Ftoken=secret"],
  ["query PASSWORD upper case", "https://guide.example.net/docs?PASSWORD=secret"],
  ["path sessions letter-only identity", "https://example.com/sessions/alpha"],
  ["path THREADS upper plural identity", "https://docs.example.net/THREADS/alpha"],
  ["path turn percent-encoded slash", "https://support.example.org/turn%2Falpha"],
  ["path conversations letter-only identity", "https://reference.example.com/conversations/alpha"],
  ["path request singular identity", "https://guide.example.net/request/alpha"],
  ["path run-id kebab identity", "https://example.com/run-id/alpha"],
  ["path conversationId camel identity", "https://docs.example.net/conversationId/alpha"],
  ["path id_session prefix identity", "https://support.example.org/id_session/alpha"],
  ["path conversations nested encoding", "https://reference.example.com/conversations%2Falpha"],
  ["path token credential", "https://guide.example.net/docs/token/secret"],
  ["path token equals credential", "https://example.com/docs/token%3Dsecret"],
];

const JSON_SENSITIVE_CROSS_PRODUCT = JSON_SENSITIVE_CROSS_CASES.flatMap(([variant, value]) =>
  CROSS_FIELD_PLACEMENTS.map(([placement, mutate]) => [variant + " / " + placement, value, mutate] as const),
);

const URL_CROSS_FIELD_PLACEMENTS: Array<[string, PublicTextMutation]> = [
  ...CROSS_FIELD_PLACEMENTS,
  ["official source", (matrix, source) => { matrix.rows[0]!.official_sources = [source]; }],
];

const URL_SENSITIVE_CROSS_PRODUCT = URL_SENSITIVE_CROSS_CASES.flatMap(([variant, value]) =>
  URL_CROSS_FIELD_PLACEMENTS.map(([placement, mutate]) => [variant + " / " + placement, value, mutate] as const),
);

function writeMatrix(root: string, value: TestMatrix) {
  const path = join(root, "matrix.json");
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
}

describe("agent connection probe", () => {
  const workspaces: string[] = [];

  afterEach(() => {
    for (const workspace of workspaces.splice(0)) {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("只执行固定只读命令，生成脱敏的 0600 Codex inspect 结果", () => {
    const { root, privateDirectory } = createWorkspace();
    workspaces.push(root);
    const bin = join(root, "bin");
    mkdirSync(bin, { recursive: true });
    const logPath = join(root, "commands.log");
    createStub(bin, "codex", codexStub(logPath));
    const output = join(privateDirectory, "codex-inspect.local.json");

    const result = runProbe(["inspect", "--agent", "codex", "--output", output], root, bin);

    expect(result.status, result.stderr).toBe(0);
    const record = JSON.parse(readFileSync(output, "utf8")) as {
      agent: string;
      version: string;
      conclusion: string;
      checks: Array<{ command_type: string; status: string; reason: string | null }>;
      safety: Record<string, boolean>;
    };
    const failureSummary = inspectFailureSummary(record);
    const failureSummaryMessage = JSON.stringify(failureSummary);
    expect(record.version, failureSummaryMessage).toBe("9.9.9");
    expect(record.conclusion, failureSummaryMessage).toBe("readonly_cli_available");
    expect(record.checks.map((check) => check.command_type), failureSummaryMessage).toEqual([
      "version",
      "help",
      "app-server-help",
      "app-server-schema-help",
      "app-server-schema",
    ]);
    expect(Object.keys(failureSummary)).toEqual(["agent", "checks"]);
    expect(failureSummary.agent).toBe("codex");
    expect(failureSummary.checks.every((check) => Object.keys(check).join(",") === "command,status,reason")).toBe(true);
    expect(JSON.stringify(failureSummary)).not.toMatch(/stdout|stderr|env|cwd|path/i);
    expect(Object.values(record.safety).every((value) => value === false)).toBe(true);
    expect(readFileSync(output, "utf8")).not.toContain(root);
    expect(statSync(output).mode & 0o777).toBe(0o600);

    const calls = readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { args: string[]; env: string[] });
    expect(calls.map((call) => call.args)).toEqual([
      ["--version"],
      ["--help"],
      ["app-server", "--help"],
      ["app-server", "generate-json-schema", "--help"],
      expect.arrayContaining(["app-server", "generate-json-schema", "--out", expect.any(String), "--experimental"]),
    ]);
    expect(calls.every((call) => !call.env.includes("HOME") && !call.env.some((key) => key.startsWith("OCTO_")))).toBe(true);
    expect(calls.flatMap((call) => call.args)).not.toContain("resume");
    expect(calls.flatMap((call) => call.args)).not.toContain("fork");
    expect(calls.flatMap((call) => call.args)).not.toContain("daemon");
  });

  it("Claude inspect 只核查版本与帮助，不启动会话", () => {
    const { root, privateDirectory } = createWorkspace();
    workspaces.push(root);
    const bin = join(root, "bin");
    mkdirSync(bin, { recursive: true });
    const logPath = join(root, "commands.log");
    createStub(bin, "claude", claudeStub(logPath));
    const output = join(privateDirectory, "claude-inspect.local.json");

    const result = runProbe(["inspect", "--agent", "claude", "--output", output], root, bin);

    expect(result.status, result.stderr).toBe(0);
    const record = JSON.parse(readFileSync(output, "utf8")) as { version: string; conclusion: string };
    expect(record.version).toBe("9.8.7");
    expect(record.conclusion).toBe("readonly_cli_available");
    const calls = readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { args: string[] });
    expect(calls.map((call) => call.args)).toEqual([["--version"], ["--help"]]);
    expect(calls.flatMap((call) => call.args)).not.toContain("--resume");
    expect(calls.flatMap((call) => call.args)).not.toContain("--remote-control");
  });

  it("拒绝覆盖已有私有结果，且在拒绝前不调用 CLI", () => {
    const { root, privateDirectory } = createWorkspace();
    workspaces.push(root);
    const bin = join(root, "bin");
    mkdirSync(bin, { recursive: true });
    const logPath = join(root, "commands.log");
    createStub(bin, "codex", codexStub(logPath));
    const output = join(privateDirectory, "codex-inspect.local.json");
    writeFileSync(output, "sentinel\n", { mode: 0o600 });

    const result = runProbe(["inspect", "--agent", "codex", "--output", output], root, bin);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("拒绝覆盖");
    expect(readFileSync(output, "utf8")).toBe("sentinel\n");
    expect(existsSync(logPath)).toBe(false);
  });

  it.each([
    ["missing CLI", "", "unavailable"],
    ["command failure", "failure", "unverified"],
    ["command timeout", "timeout", "unverified"],
  ])("缺少 CLI、命令失败或超时不会被记成成功（%s）", (_name, behavior, expectedConclusion) => {
    const { root, privateDirectory } = createWorkspace();
    workspaces.push(root);
    let pathPrefix: string | null = null;
    if (behavior !== "") {
      const bin = join(root, "bin");
      mkdirSync(bin, { recursive: true });
      createStub(bin, "codex", codexStub(join(root, "commands.log"), behavior));
      pathPrefix = bin;
    }
    const output = join(privateDirectory, "codex-inspect.local.json");

    const result = runProbe(["inspect", "--agent", "codex", "--output", output], root, pathPrefix);

    expect(result.status, result.stderr).toBe(0);
    const record = JSON.parse(readFileSync(output, "utf8")) as {
      conclusion: string;
      checks: Array<{ command_type: string; status: string; exit_code: number | null; reason: string | null }>;
    };
    expect(record.conclusion).toBe(expectedConclusion);
    if (behavior !== "") expect(record.checks[0]?.status).not.toBe("passed");
    if (behavior === "timeout") {
      expect(record.checks.find((check) => check.command_type === "version")).toMatchObject({
        command_type: "version",
        status: "unverified",
        reason: "timeout",
      });
    }
  });

  it("矩阵检查接受完整诚实的未验证记录", () => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrix = writeMatrix(root, honestMatrix());

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).status).toBe("valid");
  });

  it("接受命令执行成功但语义未确认的未验证记录", () => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    const evidence = matrixValue.rows[0]!.inspect_evidence!;
    evidence.status = "unverified";
    evidence.commands[1] = {
      type: "help",
      status: "unverified",
      exit_code: 0,
      reason: "帮助输出未确认所需能力",
    };
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
  });

  it("接受候选内、具备连续性与项目集成证据的 verified 记录", () => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    const row = matrixValue.rows[0]!;
    row.confirmed_capability = "observe";
    row.evidence_tier = "project-integration-build-passed";
    row.status = "verified";
    row.blocking_reasons = [];
    row.continuity_evidence = {
      kind: "probe-session",
      named_evidence: true,
      original_process_active: false,
      process_exited_before_resume: false,
      same_persistent_id: false,
      official_interface: true,
      evidence_ref: "private:probe-session",
    };
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
  });

  it("接受 official-handoff、resume-idle 和 live-control 的完整合成证据", () => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    setVerifiedRow(matrixValue.rows[1]!, "official-handoff");
    setVerifiedRow(matrixValue.rows[5]!, "resume-idle");
    setVerifiedRow(matrixValue.rows[2]!, "live-control");
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
  });

  it("保留合法官方 URL、普通 URL 和中文斜杠文本", () => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    matrixValue.rows[0]!.next_verification = "观察 / 转交；参考 https://example.com/docs/agent-server";
    matrixValue.rows[5]!.official_sources = [
      "https://code.claude.com/docs/en/agent-sdk/sessions",
      "https://code.claude.com/docs/en/agent-sdk/endpoints",
    ];
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ["Codex developers host", "codex", "https://developers.openai.com/codex/cli/"],
    ["Codex Learn host", "codex", "https://learn.chatgpt.com/docs/app-server"],
    ["Claude documentation host", "claude", "https://code.claude.com/docs/en/agent-sdk/sessions"],
    ["explicit default HTTPS port", "codex", "https://developers.openai.com:443/codex/cli/"],
  ] as const)("按产品接受精确官方文档 host（%s）", (_name, product, source) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    const row = matrixValue.rows.find((candidate) => candidate.product === product)!;
    row.official_sources = [source];
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ["Codex nonofficial host", "codex", "https://example.com/docs"],
    ["Codex cross-product host", "codex", "https://code.claude.com/docs/en/hooks"],
    ["Claude cross-product host", "claude", "https://developers.openai.com/codex/cli/"],
    ["Codex lookalike suffix", "codex", "https://developers.openai.com.evil.example/docs"],
    ["Claude lookalike suffix", "claude", "https://code.claude.com.evil.example/docs"],
    ["Codex extra subdomain", "codex", "https://sub.developers.openai.com/docs"],
    ["Claude extra subdomain", "claude", "https://sub.code.claude.com/docs"],
    ["Codex non-default port", "codex", "https://developers.openai.com:8443/docs"],
  ] as const)("按产品拒绝非精确官方文档 host（%s）", (_name, product, source) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    const row = matrixValue.rows.find((candidate) => candidate.product === product)!;
    row.official_sources = [source];
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });

  it.each([
    ["Codex only version", "codex", (evidence: TestInspectEvidence) => {
      evidence.commands = evidence.commands.filter((command) => command.type === "version");
    }],
    ["Codex missing schema help", "codex", (evidence: TestInspectEvidence) => {
      evidence.commands = evidence.commands.filter((command) => command.type !== "app-server-schema-help");
    }],
    ["Codex duplicate command", "codex", (evidence: TestInspectEvidence) => {
      evidence.commands.push({ ...evidence.commands[0]! });
    }],
    ["Claude carries Codex command", "claude", (evidence: TestInspectEvidence) => {
      evidence.commands.push({ type: "app-server-help", status: "passed", exit_code: 0, reason: null });
    }],
  ] as const)("按产品拒绝非精确 inspect command 集合（%s）", (_name, product, mutate) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    const row = matrixValue.rows.find((candidate) => candidate.product === product && candidate.inspect_evidence !== null)!;
    mutate(row.inspect_evidence!);
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });

  it.each([
    ["codex", "unavailable"],
    ["codex", "unverified"],
    ["claude", "unavailable"],
    ["claude", "unverified"],
  ] as const)("完整 command 集合的 %s 记录可保留（%s）", (product, status) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    const row = matrixValue.rows.find((candidate) => candidate.product === product && candidate.inspect_evidence !== null)!;
    const evidence = row.inspect_evidence!;
    row.version = null;
    evidence.status = status;
    evidence.commands.forEach((command) => {
      command.status = status;
      command.exit_code = status === "unavailable" ? null : 0;
      command.reason = status === "unavailable" ? "CLI 不存在或不在 PATH" : "语义未确认";
    });
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ["精确编码绝对路径（普通文本）", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "C:%2F%2FWindows%2FSystem32"; }],
    ["精确编码绝对路径（嵌套 reason）", (matrix: TestMatrix) => { setNestedReason(matrix.rows[0]!, "C:%2F%2FWindows%2FSystem32"); }],
    ["精确结构化 query 凭据（普通文本）", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://example.com/docs?auth%5Btoken%5D=secret"; }],
    ["精确结构化 query 凭据（嵌套 reason）", (matrix: TestMatrix) => { setNestedReason(matrix.rows[0]!, "参考 https://example.com/docs?auth%5Btoken%5D=secret"); }],
    ["精确 session path（普通文本）", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://example.com/threads/abc12345"; }],
    ["精确 session path（嵌套 reason）", (matrix: TestMatrix) => { setNestedReason(matrix.rows[0]!, "参考 https://example.com/threads/abc12345"); }],
    ["精确 Unicode credential key（普通文本）", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = String.raw`响应 {"\u0074\u006f\u006b\u0065\u006e":"secret"}`; }],
    ["精确 Unicode credential key（嵌套 reason）", (matrix: TestMatrix) => { setNestedReason(matrix.rows[0]!, String.raw`响应 {"\u0074\u006f\u006b\u0065\u006e":"secret"}`); }],
  ])("统一规范化拒绝报告中的精确 B1 反例（%s）", (_name, mutate) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    mutate(matrixValue);
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });

  it.each(JSON_SENSITIVE_CROSS_PRODUCT)(
    "统一 canonical rule 拒绝 JSON 敏感语义交叉组合（%s）",
    (_name: string, value: string, mutate: PublicTextMutation) => {
      const { root } = createWorkspace();
      workspaces.push(root);
      const matrixValue = honestMatrix();
      mutate(matrixValue, value);
      const matrix = writeMatrix(root, matrixValue);

      const result = runProbe(["check", "--matrix", matrix], root);

      expect(result.status).not.toBe(0);
    },
  );

  it.each(URL_SENSITIVE_CROSS_PRODUCT)(
    "统一 canonical rule 拒绝 URL 敏感语义交叉组合（%s）",
    (_name: string, value: string, mutate: PublicTextMutation) => {
      const { root } = createWorkspace();
      workspaces.push(root);
      const matrixValue = honestMatrix();
      mutate(matrixValue, value);
      const matrix = writeMatrix(root, matrixValue);

      const result = runProbe(["check", "--matrix", matrix], root);

      expect(result.status).not.toBe(0);
    },
  );

  it.each([
    ["raw absolute path in array", "C://Windows/System32", (matrix: TestMatrix, value: string) => { matrix.rows[0]!.blocking_reasons = [value]; }],
    ["percent absolute path in ordinary text", "C:%2F%2FWindows%2FSystem32", (matrix: TestMatrix, value: string) => { matrix.rows[0]!.next_verification = value; }],
    ["bounded nested percent absolute path", "C:%252F%252FWindows%252FSystem32", (matrix: TestMatrix, value: string) => { setNestedReason(matrix.rows[0]!, value); }],
    ["raw JSON credential", '{"token":"secret"}', (matrix: TestMatrix, value: string) => { matrix.rows[0]!.next_verification = value; }],
    ["percent JSON credential in array", "%7B%22token%22%3A%22secret%22%7D", (matrix: TestMatrix, value: string) => { matrix.rows[0]!.blocking_reasons = [value]; }],
    ["JSON Unicode credential in nested reason", String.raw`{"\u0074\u006f\u006b\u0065\u006e":"secret"}`, (matrix: TestMatrix, value: string) => { setNestedReason(matrix.rows[0]!, value); }],
    ["percent plus JSON Unicode credential in reference", String.raw`private:%7B%22%5Cu0074%5Cu006f%5Cu006b%5Cu0065%5Cu006e%22%3A%22secret%22%7D`, (matrix: TestMatrix, value: string) => { matrix.rows[0]!.continuity_evidence.evidence_ref = value; }],
    ["raw session path in official source", "https://docs.example.com/threads/abc12345", (matrix: TestMatrix, value: string) => { matrix.rows[0]!.official_sources = [value]; }],
    ["percent session path in ordinary text", "https://docs.example.net/threads%2Fabc12345", (matrix: TestMatrix, value: string) => { matrix.rows[0]!.next_verification = value; }],
    ["bounded nested percent session path in nested reason", "https://support.example.org/threads%252Fabc12345", (matrix: TestMatrix, value: string) => { setNestedReason(matrix.rows[0]!, value); }],
    ["over-bound encoding is rejected", "C:%2525252F%2525252FWindows%2525252FSystem32", (matrix: TestMatrix, value: string) => { matrix.rows[0]!.next_verification = value; }],
  ])("统一规范化拒绝等价敏感表示（%s）", (_name, value, mutate) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    mutate(matrixValue, value);
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });

  it.each([
    ["bracket query key", "https://example.com/docs?auth%5Btoken%5D=secret"],
    ["dot query key", "https://docs.example.net/docs?auth.token=secret"],
    ["parenthesized query key", "https://support.example.org/docs?auth(token)=secret"],
    ["compound bracket query key", "https://reference.example.com/docs?client%5Bsecret%5D=secret"],
    ["nested encoded query key", "https://guide.example.net/docs?auth%2528token%2529=secret"],
  ])("拒绝 query 结构化键的同根变体（%s）", (_name, value) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    matrixValue.rows[0]!.next_verification = `参考 ${value}`;
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });

  it.each([
    "https://example.com/session/abc12345",
    "https://docs.example.net/sessions/abc12345",
    "https://support.example.org/thread/xyz98765",
    "https://reference.example.com/threads/xyz98765",
    "https://guide.example.net/turn/turn12345",
    "https://help.example.org/turns/turn12345",
    "https://example.com/threads%2Fabc12345",
  ])("拒绝 session/thread/turn URL 身份段（%s）", (value) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    matrixValue.rows[0]!.next_verification = `参考 ${value}`;
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });

  it("仓库矩阵通过自身结构检查", () => {
    const result = runProbe(
      ["check", "--matrix", "docs/agent-connection-matrix.json"],
      process.cwd(),
    );

    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ["missing required mode", (matrix: TestMatrix) => { matrix.rows = matrix.rows.filter((row) => row.mode !== "codex-tui"); }],
    ["unknown capability", (matrix: TestMatrix) => { matrix.rows[0]!.candidate_capabilities = ["teleport"]; }],
    ["confirmed capability outside candidates", (matrix: TestMatrix) => {
      const row = matrix.rows[0]!;
      row.candidate_capabilities = ["observe", "unavailable"];
      row.confirmed_capability = "live-control";
      row.evidence_tier = "project-integration-build-passed";
      row.status = "verified";
      row.blocking_reasons = [];
      row.continuity_evidence = { kind: "user-session", named_evidence: true, original_process_active: true, process_exited_before_resume: false, same_persistent_id: true, official_interface: true, evidence_ref: "private:user-session" };
    }],
    ["unverified row with end-to-end tier", (matrix: TestMatrix) => { matrix.rows[0]!.evidence_tier = "end-to-end-passed"; }],
    ["fixture as end to end", (matrix: TestMatrix) => {
      const row = matrix.rows[0]!;
      row.status = "verified";
      row.confirmed_capability = "observe";
      row.blocking_reasons = [];
      row.continuity_evidence = { kind: "fixture", named_evidence: false, original_process_active: false, process_exited_before_resume: false, same_persistent_id: false, official_interface: false, evidence_ref: "fixture:offline" };
    }],
    ["live control without named evidence", (matrix: TestMatrix) => {
      const row = matrix.rows[2]!;
      setVerifiedRow(row, "live-control", { named_evidence: false });
    }],
    ["resume without continuity", (matrix: TestMatrix) => {
      const row = matrix.rows[2]!;
      setVerifiedRow(row, "resume-idle", { process_exited_before_resume: false });
    }],
    ["verified without named evidence", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[0]!, "observe", { named_evidence: false });
    }],
    ["verified without evidence ref", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[0]!, "observe", { evidence_ref: null });
    }],
    ["official handoff without official interface", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[1]!, "official-handoff", { official_interface: false });
    }],
    ["official handoff with different persistent id", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[1]!, "official-handoff", { same_persistent_id: false });
    }],
    ["resume without named evidence", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[5]!, "resume-idle", { named_evidence: false });
    }],
    ["resume without official interface", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[5]!, "resume-idle", { official_interface: false });
    }],
    ["resume before original exit", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[5]!, "resume-idle", { process_exited_before_resume: false });
    }],
    ["resume while original process is active", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[5]!, "resume-idle", { original_process_active: true, process_exited_before_resume: false });
    }],
    ["resume with different persistent id", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[5]!, "resume-idle", { same_persistent_id: false });
    }],
    ["resume without evidence ref", (matrix: TestMatrix) => {
      setVerifiedRow(matrix.rows[5]!, "resume-idle", { evidence_ref: null });
    }],
    ["failed command recorded as verified", (matrix: TestMatrix) => {
      const row = matrix.rows[0]!;
      const evidence = row.inspect_evidence as { status: string; commands: Array<{ status: string; exit_code: number; reason: string | null }> };
      evidence.status = "unverified";
      evidence.commands[0] = { status: "unverified", exit_code: 23, reason: "固定只读命令失败" };
      row.status = "verified";
      row.confirmed_capability = "observe";
      row.blocking_reasons = [];
    }],
    ["passed command with non-zero exit", (matrix: TestMatrix) => {
      const evidence = matrix.rows[0]!.inspect_evidence!;
      evidence.commands[0] = { type: "version", status: "passed", exit_code: 23, reason: null };
    }],
    ["public path or session id", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "/Users/private/session-12345678-1234-1234-1234-123456789abc"; }],
    ["short POSIX path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "/a"; }],
    ["nested short POSIX path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "/a/b"; }],
    ["nested POSIX path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "/go/x"; }],
    ["long POSIX path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "/very-long-directory-name/with/many/components/probe-output"; }],
    ["Unicode POSIX path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "/用户数据/会话"; }],
    ["trailing punctuation POSIX path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "详情见：(/private/tmp/probe-output)."; }],
    ["Windows absolute path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "C:\\Users\\owner\\probe-output"; }],
    ["Windows double slash absolute path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "C://Users/owner/probe-output"; }],
    ["Windows UNC path", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "\\\\server\\share\\probe-output"; }],
    ["real hostname in host alias", (matrix: TestMatrix) => { matrix.rows[0]!.host_alias = "workstation.example.com"; }],
    ["public IPv4 in host alias", (matrix: TestMatrix) => { matrix.rows[0]!.host_alias = "8.8.8.8"; }],
    ["private IPv4 in array text", (matrix: TestMatrix) => { matrix.rows[0]!.blocking_reasons = ["私网地址 192.168.1.10"]; }],
    ["public IPv4 in nested reason", (matrix: TestMatrix) => {
      const evidence = matrix.rows[0]!.inspect_evidence!;
      evidence.status = "unverified";
      evidence.commands[0] = { type: "version", status: "unverified", exit_code: 0, reason: "地址 8.8.8.8 未脱敏" };
    }],
    ["compressed public IPv6", (matrix: TestMatrix) => { matrix.rows[0]!.host_alias = "2001:db8::1"; }],
    ["full public IPv6", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "2001:0db8:0000:0000:0000:ff00:0042:8329"; }],
    ["bracketed public IPv6", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "[2001:db8::1]"; }],
    ["bracketed private IPv6", (matrix: TestMatrix) => { matrix.rows[0]!.blocking_reasons = ["地址 [fe80::1] 未脱敏"]; }],
    ["compressed private IPv6 in nested reason", (matrix: TestMatrix) => {
      const evidence = matrix.rows[0]!.inspect_evidence!;
      evidence.status = "unverified";
      evidence.commands[0] = { type: "version", status: "unverified", exit_code: 0, reason: "地址 fc00::1 未脱敏" };
    }],
    ["URL public IPv4 host", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://8.8.8.8/docs"; }],
    ["URL bracketed IPv6 host", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://[2001:db8::1]/docs"; }],
    ["file URL", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 file:///private/tmp/probe-output"; }],
    ["unix URL", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 unix:///private/tmp/socket"; }],
    ["URL username", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://user@example.com/docs"; }],
    ["URL password", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://:password@example.com/docs"; }],
    ["URL username and password", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://user:password@example.com/docs"; }],
    ["URL escaped userinfo", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://user%40example.com:p%40ss@example.com/docs"; }],
    ["URL sensitive query", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://example.com/docs?api%5Fkey=secret"; }],
    ["URL escaped sensitive query", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://example.com/docs?x=token%3Dsecret"; }],
    ["URL pathname credential", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "参考 https://example.com/docs/token/secret"; }],
    ["URL pathname credential in nested reason", (matrix: TestMatrix) => {
      const evidence = matrix.rows[0]!.inspect_evidence!;
      evidence.status = "unverified";
      evidence.commands[0] = { type: "version", status: "unverified", exit_code: 0, reason: "参考 https://example.com/docs/token%3Dsecret" };
    }],
    ["URL pathname credential in array", (matrix: TestMatrix) => {
      matrix.rows[0]!.blocking_reasons = ["参考 https://example.com/docs/token/secret"];
    }],
    ["URL pathname credential in official source", (matrix: TestMatrix) => {
      matrix.rows[0]!.official_sources = ["https://example.com/docs/token=secret"];
    }],
    ["URL pathname credential in reference", (matrix: TestMatrix) => {
      matrix.rows[0]!.continuity_evidence.evidence_ref = "private:https://example.com/docs/token=secret";
    }],
    ["double encoded URL query credential", (matrix: TestMatrix) => {
      matrix.rows[0]!.next_verification = "参考 https://example.com/docs?x=token%253Dsecret";
    }],
    ["double encoded URL query credential in nested reason", (matrix: TestMatrix) => {
      const evidence = matrix.rows[0]!.inspect_evidence!;
      evidence.status = "unverified";
      evidence.commands[0] = { type: "version", status: "unverified", exit_code: 0, reason: "参考 https://example.com/docs?x=token%253Dsecret" };
    }],
    ["quoted JSON credential in array", (matrix: TestMatrix) => {
      matrix.rows[0]!.blocking_reasons = ['响应 {"token":"secret"} 未脱敏'];
    }],
    ["quoted JSON credential in reference", (matrix: TestMatrix) => {
      matrix.rows[0]!.continuity_evidence.evidence_ref = 'private:{"token":"secret"}';
    }],
    ["session identifier", (matrix: TestMatrix) => { matrix.rows[0]!.next_verification = "绑定 sess_abcdef1234567890"; }],
    ["credential", (matrix: TestMatrix) => { matrix.rows[0]!.blocking_reasons = ["api_key=sk_test_abcdef1234567890"]; }],
    ["nested command reason path", (matrix: TestMatrix) => {
      const row = matrix.rows[0]!;
      const evidence = row.inspect_evidence!;
      evidence.status = "unverified";
      evidence.commands[0] = { type: "version", status: "unverified", exit_code: 0, reason: "语义未确认，详情见 /private/tmp/probe-output" };
    }],
  ])("矩阵拒绝危险或矛盾记录（%s）", (_name, mutate) => {
    const { root } = createWorkspace();
    workspaces.push(root);
    const matrixValue = honestMatrix();
    mutate(matrixValue);
    const matrix = writeMatrix(root, matrixValue);

    const result = runProbe(["check", "--matrix", matrix], root);

    expect(result.status).not.toBe(0);
  });
});
