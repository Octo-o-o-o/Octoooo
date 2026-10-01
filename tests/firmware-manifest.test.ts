import { spawnSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertSafeEvidence,
  parseFirmwareManifestArgs,
  runFirmwareManifest,
} from "../scripts/firmware-manifest.mjs";

const FIXED_COMMIT = "0123456789abcdef0123456789abcdef01234567";
const FIXED_NOW = "2026-08-30T00:00:00.000Z";

type Stage = "p4-stage1" | "p4-stage2" | "c6";

const stageSpecs = {
  "p4-stage1": {
    buildDir: "firmware/tab5/build-stage1-test",
    binaryName: "octoooo_tab5.bin",
    projectName: "octoooo_tab5",
    target: "esp32p4",
    profile: "minimal",
  },
  "p4-stage2": {
    buildDir: "firmware/tab5/build-stage2-test",
    binaryName: "octoooo_tab5.bin",
    projectName: "octoooo_tab5",
    target: "esp32p4",
    profile: "full",
  },
  c6: {
    buildDir: "firmware/tab5/coprocessor/build",
    binaryName: "octoooo_tab5_c6.bin",
    projectName: "octoooo_tab5_c6",
    target: "esp32c6",
    profile: "coprocessor",
  },
} as const;

function p4Config(stage: "p4-stage1" | "p4-stage2") {
  return {
    IDF_TARGET: "esp32p4",
    IDF_INIT_VERSION: "5.5.5",
    ESP32P4_TAB5_C6_BOARD: true,
    BT_ENABLED: false,
    OCTO_UI_STAGE_MINIMAL: stage === "p4-stage1",
    OCTO_UI_STAGE_FULL: stage === "p4-stage2",
    ESP_HOSTED_HOST_TRANSPORT_BUS_SDIO: true,
    ESP_HOSTED_HOST_FEAT_RPC: true,
    ESP_HOSTED_HOST_FEAT_RPC_EXT_V2: true,
    ESP_HOSTED_HOST_FEAT_WIFI: true,
    ESP_HOSTED_SDIO_RESET_ACTIVE_LOW: true,
    ESP_HOSTED_HOST_RESET_GPIO: 15,
    ESP_HOSTED_HOST_SDIO_SLOT: 1,
    ESP_HOSTED_HOST_SDIO_BUS_WIDTH: 4,
    ESP_HOSTED_HOST_SDIO_CLK_KHZ: 40000,
    ESP_HOSTED_HOST_SDIO_PIN_CLK: 12,
    ESP_HOSTED_HOST_SDIO_PIN_CMD: 13,
    ESP_HOSTED_HOST_SDIO_PIN_D0: 11,
    ESP_HOSTED_HOST_SDIO_PIN_D1: 10,
    ESP_HOSTED_HOST_SDIO_PIN_D2: 9,
    ESP_HOSTED_HOST_SDIO_PIN_D3: 8,
  };
}

function c6Config() {
  return {
    IDF_TARGET: "esp32c6",
    IDF_INIT_VERSION: "5.5.5",
    ESP32P4_TAB5_C6_BOARD: true,
    BT_ENABLED: false,
    ESP_HOSTED_CP_FOR_MCU: true,
    EH_TRANSPORT_CP_SDIO: true,
    EH_TRANSPORT_CP_SDIO_MODE_SW_AGGR: true,
    EH_TRANSPORT_CP_SDIO_HIGH_SPEED: true,
    ESP_HOSTED_CP_RPC_V2: true,
    ESP_HOSTED_CP_FEAT_WIFI: true,
  };
}

describe("固件 build manifest", () => {
  const ownedDirectories: string[] = [];

  afterEach(() => {
    for (const directory of ownedDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  function fixture(stage: Stage) {
    const spec = stageSpecs[stage];
    const repoRoot = mkdtempSync(
      path.join(tmpdir(), "octoooo-firmware-manifest-"),
    );
    ownedDirectories.push(repoRoot);
    const buildDirectory = path.join(repoRoot, spec.buildDir);
    mkdirSync(path.join(buildDirectory, "config"), { recursive: true });

    const lockPath = path.join(
      repoRoot,
      stage === "c6"
        ? "firmware/tab5/coprocessor/dependencies.lock"
        : "firmware/tab5/dependencies.lock",
    );
    mkdirSync(path.dirname(lockPath), { recursive: true });
    writeFileSync(lockPath, `lock-${stage}\n`);
    writeFileSync(path.join(buildDirectory, spec.binaryName), `binary-${stage}\n`);
    writeFileSync(
      path.join(buildDirectory, "project_description.json"),
      `${JSON.stringify({
        project_name: spec.projectName,
        target: spec.target,
        app_bin: spec.binaryName,
        git_revision: "v5.5.5",
        ignored_absolute_path: "/Users/owner/should-not-leak",
      })}\n`,
    );
    writeFileSync(
      path.join(buildDirectory, "config", "sdkconfig.json"),
      `${JSON.stringify(
        stage === "c6" ? c6Config() : p4Config(stage),
      )}\n`,
    );
    return { repoRoot, buildDir: spec.buildDir, buildDirectory, spec };
  }

  it("解析严格参数并拒绝重复、未知或额外值", () => {
    expect(
      parseFirmwareManifestArgs([
        "--stage",
        "p4-stage1",
        "--build-dir",
        "firmware/tab5/build-stage1-test",
        "--evidence",
      ]),
    ).toEqual({
      stage: "p4-stage1",
      buildDir: "firmware/tab5/build-stage1-test",
      evidence: true,
    });
    expect(() =>
      parseFirmwareManifestArgs([
        "--stage",
        "p4-stage1",
        "--stage",
        "p4-stage2",
        "--build-dir",
        "build",
      ]),
    ).toThrow(/重复参数: --stage/);
    expect(() => parseFirmwareManifestArgs(["--unknown"])).toThrow(/未知参数/);
    expect(() => parseFirmwareManifestArgs(["extra"])).toThrow(/多余参数/);
  });

  it.each(["p4-stage1", "p4-stage2", "c6"] as const)(
    "%s 正例只产生 allowlist manifest",
    (stage) => {
      const { repoRoot, buildDir, spec } = fixture(stage);
      const manifest = runFirmwareManifest({
        repoRoot,
        buildDir,
        stage,
        evidence: true,
        now: FIXED_NOW,
        gitState: { commit: FIXED_COMMIT, dirty: false },
      });

      expect(manifest).toMatchObject({
        schema_version: "1.0.0",
        created_at: FIXED_NOW,
        git: { commit: FIXED_COMMIT, dirty: false },
        esp_idf: { version: "5.5.5" },
        target: spec.target,
        stage,
        config: { profile: spec.profile },
      });
      expect(manifest.binary.path).toBe(
        `${buildDir}/${spec.binaryName}`,
      );
      const serialized = JSON.stringify(manifest);
      expect(serialized).not.toContain(repoRoot);
      expect(serialized).not.toContain("ignored_absolute_path");
      expect(serialized).not.toMatch(
        /ssid|password|token|topic|callback|sdkconfig/i,
      );
    },
  );

  it("默认原子落盘、mode 0600，并记录 dirty 工作树", () => {
    const { repoRoot, buildDir, buildDirectory } = fixture("p4-stage1");
    const manifest = runFirmwareManifest({
      repoRoot,
      buildDir,
      stage: "p4-stage1",
      now: new Date(FIXED_NOW),
      gitState: { commit: FIXED_COMMIT, dirty: true },
    });
    const output = path.join(buildDirectory, "octoooo-build-manifest.json");
    const metadata = lstatSync(output);
    expect(metadata.isFile()).toBe(true);
    expect(metadata.isSymbolicLink()).toBe(false);
    expect(metadata.mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(output, "utf8"))).toEqual(manifest);
    expect(manifest.git.dirty).toBe(true);
  });

  it("原子写失败后不删除同路径外部替换文件", () => {
    const { repoRoot, buildDir, buildDirectory } = fixture("p4-stage1");
    const movedOwned = path.join(buildDirectory, "moved-owned-manifest.json");
    let temporary: string | undefined;
    let replacementContent: string | undefined;

    expect(() =>
      runFirmwareManifest({
        repoRoot,
        buildDir,
        stage: "p4-stage1",
        now: FIXED_NOW,
        gitState: { commit: FIXED_COMMIT, dirty: false },
        writeHooks: {
          renameSync: (source) => {
            temporary = source;
            renameSync(source, movedOwned);
            replacementContent = "external-manifest-replacement\n";
            writeFileSync(source, replacementContent, { mode: 0o600 });
            chmodSync(source, 0o600);
            throw new Error("injected-manifest-rename-failure");
          },
        },
      }),
    ).toThrow("manifest 写入失败");

    expect(temporary).toBeDefined();
    expect(readFileSync(temporary!, "utf8")).toBe(replacementContent);
    expect(lstatSync(temporary!).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(movedOwned, "utf8"))).toMatchObject({
      stage: "p4-stage1",
    });
    expect(lstatSync(movedOwned).mode & 0o777).toBe(0o600);
  });

  it("缺 binary 时失败且错误不回显路径", () => {
    const { repoRoot, buildDir, buildDirectory, spec } = fixture("p4-stage2");
    unlinkSync(path.join(buildDirectory, spec.binaryName));
    let message = "";
    try {
      runFirmwareManifest({
        repoRoot,
        buildDir,
        stage: "p4-stage2",
        evidence: true,
        now: FIXED_NOW,
        gitState: { commit: FIXED_COMMIT, dirty: false },
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/binary 不存在/);
    expect(message).not.toContain(repoRoot);
  });

  it("拒绝 build 目录和 binary symlink", () => {
    const first = fixture("p4-stage1");
    const buildLink = path.join(first.repoRoot, "firmware/tab5/build-link");
    symlinkSync(first.buildDirectory, buildLink, "dir");
    expect(() =>
      runFirmwareManifest({
        repoRoot: first.repoRoot,
        buildDir: "firmware/tab5/build-link",
        stage: "p4-stage1",
        evidence: true,
        gitState: { commit: FIXED_COMMIT, dirty: false },
      }),
    ).toThrow(/build directory 路径无效/);

    const second = fixture("p4-stage1");
    const binary = path.join(second.buildDirectory, second.spec.binaryName);
    const target = path.join(second.buildDirectory, "real.bin");
    writeFileSync(target, "binary\n");
    unlinkSync(binary);
    symlinkSync(target, binary);
    expect(() =>
      runFirmwareManifest({
        repoRoot: second.repoRoot,
        buildDir: second.buildDir,
        stage: "p4-stage1",
        evidence: true,
        gitState: { commit: FIXED_COMMIT, dirty: false },
      }),
    ).toThrow(/binary 文件无效/);
  });

  it("evidence 递归拒绝敏感 key 和值且不回显 sentinel", () => {
    const sensitiveValues = [
      "/Users/owner/private",
      "prefix /home/owner/private",
      "C:\\Users\\owner\\private",
      "\\\\server\\share\\private",
      "https://gateway.example.test/ws",
      "ws://gateway.example.test/ws",
      "wss://gateway.example.test/ws",
      "203.0.113.77",
      "device.example.tail123.ts.net",
    ];
    for (const value of sensitiveValues) {
      let message = "";
      try {
        assertSafeEvidence({ safe: { nested: value } });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toBe("evidence 含敏感值");
      expect(message).not.toContain(value);
    }
    for (const key of ["wifi_ssid", "apiToken", "callbackUrl", "sdkconfig"]) {
      expect(() => assertSafeEvidence({ [key]: "redacted" })).toThrow(
        /evidence 含敏感字段/,
      );
    }
    expect(() => assertSafeEvidence({ endpoint: "127.0.0.1" })).not.toThrow();
  });

  it("CLI 参数错误只输出单行脱敏 JSON", () => {
    const result = spawnSync(
      process.execPath,
      ["scripts/firmware-manifest.mjs", "--stage", "/Users/private"],
      { cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(result.stderr)).toEqual({ error: "无效参数: --stage" });
    expect(result.stderr).not.toContain("/Users/private");
  });

  it("覆盖既有 manifest 时不沿用宽松权限", () => {
    const { repoRoot, buildDir, buildDirectory } = fixture("c6");
    const output = path.join(buildDirectory, "octoooo-build-manifest.json");
    writeFileSync(output, "stale\n");
    chmodSync(output, 0o644);
    runFirmwareManifest({
      repoRoot,
      buildDir,
      stage: "c6",
      now: FIXED_NOW,
      gitState: { commit: FIXED_COMMIT, dirty: false },
    });
    expect(lstatSync(output).mode & 0o777).toBe(0o600);
  });
});
