#!/usr/bin/env node
import {agentProfileCommand,agentProfileKinds} from "./agent-profile-editor.js";
import {backupScheduleCommand,startBackupScheduler} from "./backup-schedule.js";
import {runLinuxManagedService,linuxManagedControl,linuxServiceUnit} from "./linux-managed-service.js";
import {startTailscaleTlsProxy} from "./tailscale-tls-proxy.js";
import {tailscaleAccess} from "./tailscale-access.js";
import {settingsTransfer,importedSettingsUpdate} from "./settings-transfer.js";
import { compatibilityResourceUrl } from "./entrypoint.js";
import {parse as loadEnvText} from "dotenv";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { Gateway } from "./gateway.js";
import {localBackupConfiguration} from "./backup-cloud/local.js";
import {backupFileCommand,cleanupBackupFile} from "./backup-file.js";
import {settingsView} from "./settings-registry.js";
import {parseSettingsUpdate,settingsRevision,settingsContent,settingsChanges,settingsCompanions} from "./settings-update.js";
import { resolveManagedRuntimeEnv, pendingManagedRestore } from "./restore-runtime-selection.js";
import { RuntimeWriterLease } from "./runtime-writer-lease.js";
import { RestoreMaintenanceJournal } from "./restore-maintenance-journal.js";
import { restoreMaintenanceCommand } from "./restore-maintenance-cli.js";
import { importLegacyRuntimeCombination } from "./runtime-combination-legacy.js";
import { captureCurrentNativeBootstrap } from "./native-bootstrap-observation.js";
import { resolveCurrentNativeCombination, currentNativeCombinationSource } from "./native-runtime-combination.js";
import { stageConfigurationRuntimeCombination, commitConfigurationRuntimeCombination } from "./runtime-combination-configuration.js";
import { pendingRestoreCombinationPublication } from "./runtime-combination-restore.js";
import { pendingManagedUpgrade } from "./upgrade-maintenance-status.js";
import { ensurePrivateDirectory, readPrivateFileSync, writePrivateFileExclusive } from "./private-fs.js";
import { loadRuntimeEnvFile } from "./runtime-env.js";
import { redactErrorMessage } from "./redact.js";
import { desktopRequest, installDesktopTls, loadDesktopTls } from "./desktop-tls.js";
import { gatewayOrigin } from "./endpoint.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args.shift() ?? "start";
  if (["help", "--help", "-h"].includes(command)) {
    console.log("Anyvia Gateway: anyvia [start|init|status|probe|describe|configure|owner-token|cli] [--home <directory>] [arguments]\nconfigure --port <1-65535> --session-scan <true|false>（停止后设置）\nstart 自动初始化并以前台方式运行；Ctrl+C 停止。默认数据目录 ~/.anyvia。\nbackup-file：stdin JSON 导出/检查加密资料包（export/import）；backup-file-cleanup：清理已完成暂存（id）。\nsettings-read：参数清单；settings-preview/settings-apply：stdin JSON 预览/应用，绑定 revision。\nsettings-transfer：stdin JSON 导出/预览选择性配置包；settings-import-apply：按已预览 digest/revision 应用。\ntailscale-access：stdin JSON 预览/启停本节点的 tailnet 入口；不迁移登录身份。\nagent-profile：stdin JSON 逐字段读取/暂存 Agent 配置；通过 settings-apply 应用。\nbackup-schedule：stdin JSON 读取/保存/运行自动备份策略和本机口令托管。\nmanaged-unit/managed-start/managed-control：Linux 用户服务定义、监督启动与恢复切换。\nowner-token 显式显示管理密钥；请仅在自己的终端运行。\nanyvia cli send hello：向本机网关发送一条消息。");
    return;
  }
  if (!["agent-profile", "backup-schedule", "managed-start", "managed-control", "managed-unit", "start", "init", "status", "probe", "describe", "configure", "owner-token", "cli", "desktop-state", "desktop-tls", "upgrade-status", "upgrade-observe", "upgrade-adopt-current", "restore-status", "restore-begin", "restore-prepare", "restore-verify", "restore-rollback", "backup-file", "backup-file-cleanup", "tailscale-access", "settings-read", "settings-preview", "settings-apply", "settings-transfer", "settings-import-apply"].includes(command)) throw new Error("未知命令；运行 anyvia --help");
  let requestedHome: string | undefined;
  if (args[0] === "--home") {
    args.shift(); requestedHome = args.shift();
    if (!requestedHome || requestedHome.startsWith("--")) throw new Error("--home 缺少目录");
  }
  let restoreOperation: string | undefined;
  if (["start", "describe", "owner-token", "restore-status", "probe"].includes(command) && args[0] === "--restore-operation") {
    args.shift(); restoreOperation = args.shift();
    if (!restoreOperation || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(restoreOperation)) throw new Error("恢复任务标识无效");
  }
  let maintenanceInput: unknown;
  if (command === "restore-prepare" && args.length > 0) {
    if (args.length !== 4 || args[0] !== "--operation" || args[2] !== "--revision" || !/^[0-9]+$/u.test(args[3]!)) throw new Error("恢复准备参数无效");
    maintenanceInput = { id: args[1], revision: Number(args[3]) }; args.length = 0;
  }
  if (!["cli", "configure"].includes(command) && args.length !== 0) throw new Error("参数格式：--home <directory>");
  const home = resolve(requestedHome ?? process.env.ANYVIA_HOME ?? (process.platform === "win32" ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Anyvia") : join(homedir(), ".anyvia")));
  const root = fileURLToPath(new URL("../", compatibilityResourceUrl(import.meta.url)));
  const metadata = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { anyviaRuntime?: { platform: string; arch: string; abi: string } };
  const runtime = metadata.anyviaRuntime;
  if (!runtime || runtime.platform !== process.platform || runtime.arch !== process.arch || runtime.abi !== process.versions.modules) {
    throw new Error("安装包与当前 OS/CPU/Node ABI 不匹配；请使用匹配的安装包及 Node 22。");
  }
  if(command==="managed-unit"){console.log(linuxServiceUnit(home,fileURLToPath(import.meta.url)));return;}
  if(command==="managed-start"){await runLinuxManagedService(home,fileURLToPath(import.meta.url));return;}
  if(command==="managed-control"){let input="";for await(const chunk of process.stdin){input+=String(chunk);if(Buffer.byteLength(input)>8192)throw Error("受管请求过大");}console.log(JSON.stringify(await linuxManagedControl(home,JSON.parse(input))));return;}
  if (command === "upgrade-status") {
    console.log(JSON.stringify({pending:pendingManagedUpgrade(home)})); return;
  }
  // This guard prevents ordinary installer commands from selecting the old
  // database during an unfinished upgrade. Narrow maintenance commands have
  // their own journal CAS and shared home lease; no target execution exists yet.
  if (command !== "restore-status" && pendingManagedUpgrade(home) !== null) {
    throw new Error("升级维护尚未完成；资料已保留，请通过本机监督器核对后继续");
  }
  if (command === "upgrade-observe") {
    if (pendingManagedRestore(home)) throw new Error("恢复维护尚未完成；不能重新捕获原运行组合");
    console.log(JSON.stringify(captureCurrentNativeBootstrap(home,resolve(root),import.meta.url))); return;
  }
  if (command === "upgrade-adopt-current") {
    if (existsSync(join(home,"runtime-selection.sqlite"))) throw new Error("运行组合已存在；请核对原任务，不重新捕获");
    const receipt=captureCurrentNativeBootstrap(home,resolve(root),import.meta.url);
    const selected=importLegacyRuntimeCombination(home,receipt.root,receipt.manifestSha256,receipt.manifestPath);
    console.log(JSON.stringify({selectionId:selected.id,targetExecutionAuthorized:false,publisherVerified:false})); return;
  }
  if (command === "restore-status") {
    let pending = pendingManagedRestore(home);
    if (!pending && existsSync(join(home,"runtime-selection.sqlite"))) pending = pendingRestoreCombinationPublication(home);
    if (restoreOperation !== undefined) { const journal = new RestoreMaintenanceJournal(home); try { pending = journal.get(restoreOperation); } finally { journal.close(); } }
    console.log(JSON.stringify({ pending: pending === null ? null : { id: pending.id, revision: pending.revision, phase: pending.phase } }));
    return;
  }
  if (["restore-begin", "restore-prepare", "restore-verify", "restore-rollback"].includes(command)) {
    if (maintenanceInput === undefined) {
      const chunks: Buffer[] = []; let bytes = 0;
      for await (const chunk of process.stdin) { const value = Buffer.from(chunk as Uint8Array); bytes += value.length; if (bytes > 8192) throw new Error("本机恢复请求过大"); chunks.push(value); }
      maintenanceInput = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    }
    const source=currentNativeCombinationSource(home,resolve(root),import.meta.url);
    console.log(JSON.stringify(await restoreMaintenanceCommand(command, home, root, maintenanceInput,source?.source))); return;
  }
  if (restoreOperation !== undefined) {
    const pending = pendingManagedRestore(home);
    if (!pending || pending.id !== restoreOperation || pending.phase !== "started") throw new Error("恢复尚未进入受监督启动阶段");
  }
  const combination = resolveCurrentNativeCombination(home,resolve(root),import.meta.url,restoreOperation);
  const envFile = combination?.envFile ?? resolveManagedRuntimeEnv(home, restoreOperation);
  let saved = loadRuntimeEnvFile(envFile);
  if (!saved) {
    if (!["init", "start"].includes(command)) throw new Error("尚未初始化；先运行 anyvia init");
    ensurePrivateDirectory(home);
    const entries = {
      OCTO_HOST: "127.0.0.1", OCTO_PORT: "8787", OCTO_SESSION_SCAN: "false", OCTO_QUOTA_OFFICIAL: "0",
      OCTO_SOURCE_TOKEN: randomBytes(32).toString("hex"), OCTO_OWNER_TOKEN: randomBytes(32).toString("hex"),
    };
    writePrivateFileExclusive(envFile, Object.entries(entries).map(([key, value]) => `${key}=${value}`).join("\n") + "\n");
    saved = loadRuntimeEnvFile(envFile)!;
  }
  const env = {
    ...saved,
    OCTO_DB_PATH: saved.OCTO_DB_PATH ?? join(home, "data", "gateway.sqlite"),
    OCTO_EVENT_LOG: saved.OCTO_EVENT_LOG ?? join(home, "logs", "events.jsonl"),
    OCTO_DEVICES_PATH: saved.OCTO_DEVICES_PATH ?? join(root, "devices.yaml"),
  };
  // Local configuration repair must remain available when an existing profile
  // fails its parser. Apply/stage still validate the complete proposed settings.
  const repairCommand = ["agent-profile", "init", "describe", "probe", "status", "configure", "settings-read", "settings-preview", "settings-apply", "settings-import-apply", "desktop-state", "desktop-tls"].includes(command);
  const profileKeys = new Set(agentProfileKinds.map(kind => kind.key));
  const config = loadConfig(repairCommand ? Object.fromEntries(Object.entries(env).filter(([key]) => !profileKeys.has(key))) : env, home, { envFile,resourcesRoot:root });
  config.personalBackup ??= localBackupConfiguration(home);
  if(command==="agent-profile"||command==="backup-schedule"||command==="backup-file"||command==="settings-transfer"||command==="backup-file-cleanup"||command==="tailscale-access"){
    const chunks:Buffer[]=[];let size=0;
    for await(const chunk of process.stdin){const bytes=Buffer.from(chunk as Uint8Array);size+=bytes.length;if(size>65536)throw Error("备份文件请求过大");chunks.push(bytes);}
    const bytes=Buffer.concat(chunks);try{console.log(JSON.stringify(await (command==="agent-profile"?agentProfileCommand(home,envFile,root,JSON.parse(bytes.toString("utf8"))):command==="backup-schedule"?backupScheduleCommand(home,config,JSON.parse(bytes.toString("utf8"))):command==="tailscale-access"?tailscaleAccess(home,saved,JSON.parse(bytes.toString("utf8"))):command==="backup-file-cleanup"?cleanupBackupFile(home,JSON.parse(bytes.toString("utf8")).id):command==="backup-file"?backupFileCommand(home,config,JSON.parse(bytes.toString("utf8"))):settingsTransfer(readPrivateFileSync(envFile),JSON.parse(bytes.toString("utf8"))))));}finally{bytes.fill(0);for(const part of chunks)part.fill(0);}return;
  }
  config.desktopTls = loadDesktopTls(home);
  if (command === "desktop-tls") {
    if (config.host !== "127.0.0.1") throw new Error("本机 TLS 只允许 IPv4 loopback");
    const chunks: Buffer[] = []; let bytes = 0;
    for await (const chunk of process.stdin) { const part = Buffer.from(chunk as Uint8Array); bytes += part.length; if (bytes > 32768) throw new Error("本机 TLS 请求过大"); chunks.push(part); }
    const input = Buffer.concat(chunks).toString("utf8").trim();
    const tls = input ? installDesktopTls(home, JSON.parse(input)) : config.desktopTls;
    console.log(JSON.stringify({ installed: !!tls, sha256: tls?.sha256 ?? null })); return;
  }
  config.webRoot = new URL("../web/", compatibilityResourceUrl(import.meta.url)).href;
  const localHost = config.host === "0.0.0.0" ? "127.0.0.1" : config.host === "::" ? "[::1]" : config.host.includes(":") ? `[${config.host}]` : config.host;
  const url = `${config.desktopTls ? "https" : "http"}://${localHost}:${config.port}`;
  const instance = createHash("sha256").update(config.ownerToken).digest("hex");
  if (command === "desktop-state") {
    const file = join(home, "windows-desktop.json");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of process.stdin) { const bytes = Buffer.from(chunk as Uint8Array); size += bytes.length; if (size > 65536) throw new Error("面板设置过大"); chunks.push(bytes); }
    const input = Buffer.concat(chunks).toString("utf8").trim();
    if (!input) { console.log(existsSync(file) ? readPrivateFileSync(file) : JSON.stringify({instance,id:`web-desktop-${randomBytes(16).toString("hex")}`,token:null,preferences:{},run:false})); return; }
    const value = JSON.parse(input) as Record<string, unknown>;
    const keys = ["octoooo.skin","octoooo.eink","octoooo.fontStep","octoooo.deviceLabel","octoooo.deskWidgets","octoooo.pages"];
    if (Object.keys(value).some((key) => !["instance","id","token","preferences","run"].includes(key)) || value.instance !== instance || typeof value.id !== "string" || !/^web-desktop-[a-z0-9-]{16,80}$/u.test(value.id) || (value.token !== null && (typeof value.token !== "string" || value.token.length < 16 || value.token.length > 256)) || typeof value.run !== "boolean" || !value.preferences || typeof value.preferences !== "object" || Array.isArray(value.preferences)) throw new Error("面板设置无效");
    for (const [key, preference] of Object.entries(value.preferences)) if (!keys.includes(key) || typeof preference !== "string" || Buffer.byteLength(preference) > 8192) throw new Error("外观设置无效");
    const temporary = join(home, `desktop-${randomBytes(16).toString("hex")}.tmp`);
    writePrivateFileExclusive(temporary, JSON.stringify(value));
    if (existsSync(file)) readPrivateFileSync(file);
    renameSync(temporary, file); console.log('{"saved":true}'); return;
  }
  if (command === "describe") {
    console.log(JSON.stringify({ home, port: config.port, host: config.host, url, instance, tlsSha256: config.desktopTls?.sha256 ?? null, sessionScan: config.sessionScan?.enabled ?? false })); return;
  }
  const probe = async (): Promise<boolean> => {
    const challenge = randomBytes(32).toString("hex");
    try {
      const response = await desktopRequest(url, config.desktopTls, `/v1/local/identity?challenge=${challenge}`, { signal: AbortSignal.timeout(1500) });
      if (!response.ok) return false;
      const body = await response.json() as { proof?: string };
      if (typeof body.proof !== "string" || !/^[a-f0-9]{64}$/u.test(body.proof)) return false;
      return timingSafeEqual(Buffer.from(body.proof, "hex"), createHmac("sha256", config.ownerToken).update(`anyvia-desktop-v1:${challenge}`).digest());
    } catch { return false; }
  };
  if (command === "probe") {
    if (!await probe()) throw new Error("未发现与当前实例匹配的就绪网关");
    console.log(JSON.stringify({ ready: true, url, instance })); return;
  }
  if(command==="settings-read"){const content=readPrivateFileSync(envFile);console.log(JSON.stringify({revision:settingsRevision(content),settings:settingsView(loadEnvText(content)),home,envFile,applyMode:"restart"}));return;}
  if (["configure","settings-preview","settings-apply","settings-import-apply"].includes(command)) {
    let updates:Record<string,string|null>={};let expectedRevision:string|undefined;let capturedContent:string|undefined;
    if(command!=="configure"){const chunks:Buffer[]=[];let size=0;for await(const chunk of process.stdin){const bytes=Buffer.from(chunk as Uint8Array);size+=bytes.length;if(size>65536)throw Error("设置请求过大");chunks.push(bytes);}const original=readPrivateFileSync(envFile),bytes=Buffer.concat(chunks);try{const input=JSON.parse(bytes.toString("utf8"));updates=command==="settings-import-apply"?await importedSettingsUpdate(original,input):parseSettingsUpdate(input,original);expectedRevision=settingsRevision(original);capturedContent=original;}finally{bytes.fill(0);for(const part of chunks)part.fill(0);}}
    for (let index = 0; index < args.length; index += 2) {
      const key = args[index]; const value = args[index + 1];
      if (key === "--port" && value && /^[1-9][0-9]{0,4}$/u.test(value) && Number(value) <= 65535 && !updates.OCTO_PORT) updates.OCTO_PORT = value;
      else if (key === "--session-scan" && ["true", "false"].includes(value ?? "") && !updates.OCTO_SESSION_SCAN) updates.OCTO_SESSION_SCAN = value!;
      else throw new Error("configure 只接受一次 --port <1-65535> 和 --session-scan <true|false>");
    }
    if (!Object.keys(updates).length) throw new Error("没有配置变更");
    updates=settingsCompanions(capturedContent??readPrivateFileSync(envFile),updates);
    if(command==="settings-preview"){const original=capturedContent!,next=loadConfig({...loadEnvText(settingsContent(original,updates)),OCTO_DB_PATH:env.OCTO_DB_PATH,OCTO_EVENT_LOG:env.OCTO_EVENT_LOG,OCTO_DEVICES_PATH:env.OCTO_DEVICES_PATH},home,{envFile,resourcesRoot:root});if(next.feishuError)throw Error("飞书配置不完整或无效");console.log(JSON.stringify({revision:settingsRevision(original),changes:settingsChanges(original,updates),requiresRestart:true}));return;}
    if (await probe()) throw new Error("请先停止此实例，再修改设置");
    const lock = join(home, ".gateway-config.lock");
    mkdirSync(lock, { mode: 0o700 });
    const temporary = join(lock, "gateway.env");
    let writerLease: RuntimeWriterLease | null = null;
    try {
      if (!combination) writerLease = RuntimeWriterLease.acquire(config.databasePath);
      const original = readPrivateFileSync(envFile);
      const current = loadRuntimeEnvFile(envFile)!;
      if(expectedRevision!==undefined&&settingsRevision(original)!==expectedRevision)throw Error("设置版本已变化");
      updates=settingsCompanions(original,updates);
      const next:Record<string,string>={...current};for(const [key,value] of Object.entries(updates)){if(value===null)delete next[key];else next[key]=value;}
      const checked=loadConfig({ ...next, OCTO_DB_PATH: env.OCTO_DB_PATH, OCTO_EVENT_LOG: env.OCTO_EVENT_LOG, OCTO_DEVICES_PATH: env.OCTO_DEVICES_PATH }, home, { envFile,resourcesRoot:root });
      if(checked.feishuError)throw Error("飞书配置不完整或无效");
      const content=settingsContent(original,updates);
      writePrivateFileExclusive(temporary, content);
      if (readPrivateFileSync(envFile) !== original) throw new Error("配置已变更，请重新读取后再保存");
      writerLease?.assertCurrent();
      if (resolveManagedRuntimeEnv(home) !== envFile) throw new Error("当前配置已变化，请重新读取后核对");
      if (combination) {
        const intent=stageConfigurationRuntimeCombination(home,combination.selectionId,content,combination.source);
        commitConfigurationRuntimeCombination(home,intent.id,intent.revision,combination.source);
      }
      else if (envFile === join(home, "gateway.env")) renameSync(temporary, envFile);
      else { const journal = new RestoreMaintenanceJournal(home); try { journal.saveConfiguration(envFile, createHash("sha256").update(original).digest("hex"), content); } finally { journal.close(); } }
    } finally { try { writerLease?.close(); } finally { rmSync(lock, { recursive: true }); } }
    console.log(JSON.stringify({ saved: true })); return;
  }
  if (command === "cli") {
    if (config.desktopTls) {
      const { runCli } = await import("./cli.js");
      const logicalOrigin = gatewayOrigin(env);
      process.exitCode = await runCli(args, env, undefined, (input, init) => {
        const target = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
        if (target.origin !== logicalOrigin || target.username || target.password) throw new Error("CLI 请求越过本机实例边界");
        return desktopRequest(url, config.desktopTls, target.pathname + target.search, init);
      });
      return;
    }
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("OCTO_") && !key.startsWith("DOTENV_")));
    const child = spawn(process.execPath, [join(root, "runtime/cli.mjs"), ...args], {
      env: { ...cleanEnv, ...env, DOTENV_CONFIG_PATH: envFile }, cwd: home, stdio: "inherit",
    });
    child.once("error", () => { console.error("无法启动 CLI"); process.exitCode = 1; });
    child.once("exit", (code) => { process.exitCode = code ?? 1; });
    return;
  }
  if (command === "owner-token") { console.log(config.ownerToken); return; }
  if (command === "init") { console.log(JSON.stringify({ initialized: true, home, config: envFile })); return; }
  if (command === "status") {
    if (!await probe()) throw new Error("网关未就绪或实例不匹配");
    const response = await desktopRequest(url, config.desktopTls, "/v1/devices", {
      headers: { Authorization: `Bearer ${config.ownerToken}` }, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`网关未就绪或凭据不匹配 (${response.status})`);
    console.log(JSON.stringify({ ready: true, home })); return;
  }
  let localProtectionHost = null;
  if (process.platform === "darwin" && Number(process.env.ANYVIA_DESKTOP_PARENT_PID) === process.ppid) {
    try { const bridge = await import("./desktop/managed-desktop-host.mjs"); localProtectionHost = bridge.managedDesktopHost(); }
    catch { /* Plain CLI has no private app-owned channel; provider stays unavailable. */ }
  }
  const gateway = new Gateway(config, { localProtectionHost });
  const address = await gateway.start();
  let proxy: Awaited<ReturnType<typeof startTailscaleTlsProxy>> | undefined;
  try { if(config.desktopTls && Number(saved.ANYVIA_TAILSCALE_PROXY_PORT ?? 0)) proxy = await startTailscaleTlsProxy(Number(saved.ANYVIA_TAILSCALE_PROXY_PORT), config.port, config.desktopTls); }
  catch(error) { await gateway.stop(); throw error; }
  const scheduler = startBackupScheduler(home,config);
  const stop = async () => { await scheduler.close(); await proxy?.close(); await gateway.stop(); };
  console.log(JSON.stringify({ event: "gateway.started", ...address, owner: `${address.url}/owner`, home, config: envFile }));
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => {
    void stop().then(() => process.exit(0), () => process.exit(1));
  });
  const parent = Number(process.env.ANYVIA_DESKTOP_PARENT_PID);
  if (Number.isInteger(parent) && parent > 1 && parent === process.ppid) {
    const watchdog = setInterval(() => {
      if (process.ppid !== parent) { clearInterval(watchdog); void stop().then(() => process.exit(0), () => process.exit(1)); }
    }, 1000);
    watchdog.unref();
  }
}

void main().catch((error: unknown) => {
  console.error(redactErrorMessage(error, "网关操作失败"));
  process.exitCode = 1;
});
