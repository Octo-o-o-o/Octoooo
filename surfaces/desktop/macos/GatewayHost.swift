import AppKit
import Foundation
import CryptoKit
import ServiceManagement
import Darwin

struct GatewayDescription: Codable {
    let home: String
    let host: String
    let port: Int
    let url: String
    let instance: String
    let sessionScan: Bool
}
struct RestoreJob: Codable { let id: String; let revision: Int; let phase: String }
struct RestoreStatus: Decodable { let pending: RestoreJob? }
struct DesktopFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}
final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

func privateData(_ path: URL) throws -> Data? {
    var info = stat()
    if lstat(path.path, &info) != 0 {
        if errno == ENOENT { return nil }
        throw DesktopFailure(message: "无法读取本机私有文件。")
    }
    guard (info.st_mode & S_IFMT) == S_IFREG, info.st_nlink == 1,
          info.st_uid == getuid(), info.st_mode & 0o777 == 0o600 else {
        throw DesktopFailure(message: "本机文件权限异常，请检查数据目录；不会覆盖原文件。")
    }
    let fd = open(path.path, O_RDONLY | O_NOFOLLOW)
    guard fd >= 0 else { throw DesktopFailure(message: "无法安全打开本机文件。") }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    var actual = stat()
    guard fstat(fd, &actual) == 0, actual.st_ino == info.st_ino, actual.st_dev == info.st_dev else {
        throw DesktopFailure(message: "本机文件已变更，请重试。")
    }
    return try handle.readToEnd()
}
func writePrivateData(_ data: Data, _ path: URL) throws {
    _ = try privateData(path)
    try data.write(to: path, options: .atomic)
    guard chmod(path.path, 0o600) == 0 else { throw DesktopFailure(message: "无法设置本机文件权限。") }
}

@MainActor final class GatewayHost: ObservableObject {
    enum Phase: String { case stopped, starting, ready, external, stopping, failed }
    @Published var phase: Phase = .stopped
    @Published var message = "网关尚未启动"
    @Published var port = "8787"
    @Published var scan = false
    @Published var busy = false
    @Published var description: GatewayDescription?
    @Published var loginEnabled = false
    @Published var loginMessage = ""
    let home: URL
    let resources: URL
    private(set) var ownerToken = ""
    private(set) var process: Process?
    @Published var recovery: RestoreJob?
    private var maintenance: Process?
    private var restoreCancelled = false
    var hasMaintenance: Bool { maintenance?.isRunning == true || recovery != nil }
    private var localUnlockBroker: DesktopLocalUnlockBroker?
    private var lockFD: Int32 = -1
    private var monitor: Task<Void, Never>?
    var onUnavailable: (() -> Void)?
    var available: Bool { phase == .ready || phase == .external }
    var ownsProcess: Bool { process?.isRunning == true }
    var title: String {
        switch phase {
        case .stopped: return "已停止"
        case .starting: return "正在启动"
        case .ready: return "正在运行"
        case .external: return "已连接 · 外部实例"
        case .stopping: return "正在停止"
        case .failed: return "需要处理"
        }
    }
    var node: URL { resources.appendingPathComponent("node/bin/node") }
    var launcher: URL { resources.appendingPathComponent("gateway/runtime/installer.mjs") }
    private var preferences: URL { home.appendingPathComponent("desktop-settings.json") }
    init(home: URL, resources: URL) {
        self.home = home; self.resources = resources
        loginEnabled = SMAppService.mainApp.status == .enabled
    }
    func environment() -> [String: String] {
        ProcessInfo.processInfo.environment.filter { key, _ in
            !key.hasPrefix("OCTO_") && !key.hasPrefix("DOTENV_") && !key.hasPrefix("DYLD_") && !["NODE_OPTIONS", "NODE_PATH", "ANYVIA_DESKTOP_PARENT_PID"].contains(key)
        }
    }
    func tool(_ command: String, _ extra: [String] = []) async throws -> Data {
        let executable = node, entry = launcher, directory = home, env = environment()
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global().async {
                let child = Process(); let output = Pipe(); let errors = Pipe()
                child.executableURL = executable
                child.arguments = [entry.path, command, "--home", directory.path] + extra
                child.environment = env; child.currentDirectoryURL = FileManager.default.temporaryDirectory
                child.standardInput = FileHandle.nullDevice; child.standardOutput = output; child.standardError = errors
                do {
                    try child.run()
                    DispatchQueue.global().asyncAfter(deadline: .now() + 15) {
                        if child.isRunning {
                            child.terminate()
                            DispatchQueue.global().asyncAfter(deadline: .now() + 2) { if child.isRunning { kill(child.processIdentifier, SIGKILL) } }
                        }
                    }
                    let data = output.fileHandleForReading.readDataToEndOfFile()
                    let errorData = errors.fileHandleForReading.readDataToEndOfFile()
                    child.waitUntilExit()
                    guard child.terminationStatus == 0 else {
                        let detail = String(data: errorData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "操作失败"
                        throw DesktopFailure(message: String(detail.prefix(400)))
                    }
                    continuation.resume(returning: data)
                } catch { continuation.resume(throwing: error) }
            }
        }
    }
    func readDescription(operation: String? = nil) async throws {
        let extra = operation.map { ["--restore-operation", $0] } ?? []
        let data = try await tool("describe", extra)
        let value = try JSONDecoder().decode(GatewayDescription.self, from: data)
        guard value.host == "127.0.0.1", URL(string: value.url)?.host == "127.0.0.1" else {
            throw DesktopFailure(message: "桌面宿主只管理 127.0.0.1 本机实例。现有 LAN 配置保留，请使用 CLI 管理或选择独立数据目录。")
        }
        description = value; port = String(value.port); scan = value.sessionScan
        ownerToken = String(data: try await tool("owner-token", extra), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard ownerToken.count >= 32 else { throw DesktopFailure(message: "本机凭据读取失败。") }
    }
    func probe() async -> Bool {
        guard let description, !ownerToken.isEmpty,
              let endpoint = URL(string: description.url + "/v1/local/identity") else { return false }
        let nonce = (UUID().uuidString + UUID().uuidString).replacingOccurrences(of: "-", with: "").lowercased()
        var components = URLComponents(url: endpoint, resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "challenge", value: nonce)]
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 2; config.timeoutIntervalForResource = 2
        let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        do {
            let (data, response) = try await session.data(from: components.url!)
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  let body = try JSONSerialization.jsonObject(with: data) as? [String: String] else { return false }
            let signature = HMAC<SHA256>.authenticationCode(for: Data("anyvia-desktop-v1:\(nonce)".utf8), using: SymmetricKey(data: Data(ownerToken.utf8)))
            return body["proof"] == signature.map { String(format: "%02x", $0) }.joined()
        } catch { return false }
    }
    private func acquireLock() throws {
        if lockFD >= 0 { return }
        let fd = open(home.appendingPathComponent(".desktop.lock").path, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600)
        guard fd >= 0 else { throw DesktopFailure(message: "无法取得实例控制锁。") }
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            close(fd)
            throw DesktopFailure(message: "另一个 Anyvia App 正在管理此数据目录，请打开已有 App。")
        }
        lockFD = fd
    }
    private func rememberStart(_ value: Bool) throws {
        try writePrivateData(try JSONSerialization.data(withJSONObject: ["startWhenOpened": value]), preferences)
    }
    func prepare() async {
        do {
            try await readRecovery()
            if recovery != nil { ownerToken = ""; phase = .failed; message = "恢复尚未完成，请核对后继续或安全回退。"; return }
            guard FileManager.default.fileExists(atPath: home.appendingPathComponent("gateway.env").path) else { return }
            try await readDescription()
            try acquireLock()
            if await probe() { phase = .external; message = "已有匹配的网关正在运行；此 App 不会停止或接管它。" }
            else if let data = try privateData(preferences),
                    let prefs = try JSONSerialization.jsonObject(with: data) as? [String: Bool], prefs["startWhenOpened"] == true {
                await start()
            }
            beginMonitoring()
        } catch { fail(error) }
    }
    func start() async {
        guard !busy && !ownsProcess && recovery == nil else { return }
        busy = true; phase = .starting; message = "正在初始化并核验本机网关…"
        defer { busy = false }
        do {
            let chosenPort = port, chosenScan = scan
            if !FileManager.default.fileExists(atPath: home.appendingPathComponent("gateway.env").path) {
                _ = try await tool("init")
                try acquireLock()
                _ = try await tool("configure", ["--port", chosenPort, "--session-scan", String(chosenScan)])
            } else {
                try acquireLock()
                try await readDescription()
                if port != chosenPort || scan != chosenScan {
                    _ = try await tool("configure", ["--port", chosenPort, "--session-scan", String(chosenScan)])
                }
            }
            try await readDescription(); try acquireLock()
            if await probe() { phase = .external; message = "已连接匹配的外部网关；停止操作由其原启动方式管理。"; beginMonitoring(); return }
            let child = try launchOwned([])
            for _ in 0..<40 {
                guard child.isRunning else { throw DesktopFailure(message: "网关启动失败。端口可能已被占用；可在停止状态修改端口。详见运行日志。") }
                if await probe() {
                    phase = .ready; message = "仅本机可连接。关闭窗口后继续运行；退出 App 会停止此实例。"
                    try rememberStart(true); beginMonitoring(); return
                }
                try await Task.sleep(nanoseconds: 250_000_000)
            }
            throw DesktopFailure(message: "启动超时。请查看运行日志，确认后重试。")
        } catch {
            await stop(persist: false)
            fail(error)
        }
    }
    private func launchOwned(_ extra: [String]) throws -> Process {
        let child = Process()
        child.executableURL = node
        let localBroker = packagedLocalUnlockBroker()
        let entry = localBroker == nil ? launcher : resources.appendingPathComponent("gateway/runtime/desktop-bootstrap.mjs")
        child.arguments = [entry.path, "start", "--home", home.path] + extra
        var env = environment(); env["ANYVIA_DESKTOP_PARENT_PID"] = String(getpid()); child.environment = env
        child.currentDirectoryURL = home; child.standardInput = FileHandle.nullDevice
        let log = home.appendingPathComponent("desktop.log")
        _ = try privateData(log)
        let fd = open(log.path, O_CREAT | O_WRONLY | O_APPEND | O_NOFOLLOW, 0o600)
        guard fd >= 0 else { throw DesktopFailure(message: "无法打开私有运行日志。") }
        let output = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        child.standardOutput = output; child.standardError = output
        if let localBroker { localBroker.configure(child); localUnlockBroker = localBroker }
        child.terminationHandler = { [weak self] ended in
            Task { @MainActor in
                guard let self, self.process === ended else { return }
                self.localUnlockBroker?.close(); self.localUnlockBroker = nil
                self.process = nil; self.onUnavailable?()
                if self.phase != .stopping { self.phase = .failed; self.message = "网关已退出（\(ended.terminationStatus)）。请检查端口及运行日志后重试。" }
            }
        }
        process = child; try child.run(); localBroker?.started()
        return child
    }
    func stop(persist: Bool = true) async {
        guard let child = process else { return }
        phase = .stopping; localUnlockBroker?.close(); localUnlockBroker = nil; onUnavailable?()
        do { try await stopOwned(child) } catch { fail(error); return }
        process = nil; phase = .stopped; message = "此 App 启动的网关已停止，数据和连接信息已保留。"
        if persist { do { try rememberStart(false) } catch { fail(error) } }
    }
    func saveSettings() async {
        guard !busy && !available && !ownsProcess && recovery == nil else { return }
        busy = true; defer { busy = false }
        do {
            _ = try await tool("init"); try acquireLock()
            _ = try await tool("configure", ["--port", port, "--session-scan", String(scan)])
            try await readDescription(); phase = .stopped; message = "设置已保存，下次启动生效。"
        } catch { fail(error) }
    }
    func setLogin(_ enabled: Bool) {
        do {
            if enabled { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
            loginEnabled = SMAppService.mainApp.status == .enabled
            loginMessage = loginEnabled ? "登录后打开 App；是否启动网关沿用上次选择。" : "如系统要求批准，请在系统设置的登录项中确认。"
        } catch { loginEnabled = SMAppService.mainApp.status == .enabled; loginMessage = "未能更改登录项。请先把 App 放入 Applications，再在系统设置中检查。" }
    }
    func reportOperationError(_ error: Error) { let alert=NSAlert();alert.messageText="操作未完成";alert.informativeText=error.localizedDescription;alert.runModal() }
    func fail(_ error: Error) { phase = .failed; message = error.localizedDescription; onUnavailable?() }
    func beginMonitoring() {
        guard monitor == nil else { return }
        monitor = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 3_000_000_000)
                guard let self, !Task.isCancelled else { return }
                if !self.available || self.busy { continue }
                let observedPhase = self.phase
                let observedProcess = self.process
                let ready = await self.probe()
                if !ready && !self.busy && self.phase == observedPhase && self.process === observedProcess {
                    self.phase = .failed; self.message = "连接已中断。请检查网关状态后重试。"; self.onUnavailable?()
                }
            }
        }
    }
    func shutdown() async {
        cancelRecovery()
        if let child = maintenance { do { try await stopOwned(child) } catch { fail(error) } }
        monitor?.cancel(); monitor = nil
        await stop(persist: false)
        if lockFD >= 0 { close(lockFD); lockFD = -1 }
    }
    private func stopOwned(_ child: Process) async throws {
        if child.isRunning { child.terminate() }
        for _ in 0..<100 { if !child.isRunning { break }; try await Task.sleep(nanoseconds: 100_000_000) }
        if child.isRunning { kill(child.processIdentifier, SIGKILL) }
        for _ in 0..<100 { if !child.isRunning { break }; try await Task.sleep(nanoseconds: 50_000_000) }
        guard !child.isRunning else { throw DesktopFailure(message: "原子进程尚未确认退出；不会切换恢复目录。") }
        child.waitUntilExit()
    }
    private func readRecovery(_ id: String? = nil) async throws {
        recovery = try JSONDecoder().decode(RestoreStatus.self, from: await tool("restore-status", id.map { ["--restore-operation", $0] } ?? [])).pending
    }
    private func maintenanceTool(_ command: String, _ body: [String: Any]? = nil, _ extra: [String] = []) async throws -> Data {
        let child = Process(), output = Pipe(), errors = Pipe(), input = Pipe()
        child.executableURL = node; child.arguments = [launcher.path, command, "--home", home.path] + extra
        child.environment = environment(); child.currentDirectoryURL = FileManager.default.temporaryDirectory
        child.standardInput = input; child.standardOutput = output; child.standardError = errors
        maintenance = child
        defer { if maintenance === child { maintenance = nil } }
        try child.run()
        // Both pipes drain concurrently; neither stderr volume nor a full pipe can deadlock the owned child.
        async let stdout: Data = Task.detached { output.fileHandleForReading.readDataToEndOfFile() }.value
        async let stderr: Data = Task.detached { errors.fileHandleForReading.readDataToEndOfFile() }.value
        do {
            if let body { let bytes = try JSONSerialization.data(withJSONObject: body); guard bytes.count <= ((command.hasPrefix("settings-") || command == "agent-profile") ? 65536 : 16384) else { throw DesktopFailure(message: "本机恢复请求过大。") }; try input.fileHandleForWriting.write(contentsOf: bytes) }
            try input.fileHandleForWriting.close()
            let deadline = Date().addingTimeInterval(1800)
            while child.isRunning {
                guard !restoreCancelled, Date() < deadline else { throw DesktopFailure(message: "恢复已暂停，已提交阶段保留；请核对后继续。") }
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            child.waitUntilExit()
            let data = await stdout, errorData = await stderr
            guard data.count <= 65536, errorData.count <= 8192 else { throw DesktopFailure(message: "本机恢复结果超出允许大小。") }
            guard child.terminationStatus == 0 else { throw DesktopFailure(message: String((String(data: errorData, encoding: .utf8) ?? "恢复操作失败").prefix(400))) }
            return data
        } catch { try? input.fileHandleForWriting.close(); try await stopOwned(child); throw error }
    }
    func cancelRecovery() { restoreCancelled = true }
    func backupFile(_ body: [String: Any]) async throws -> Data {
        guard !busy && recovery == nil else { throw DesktopFailure(message: "已有维护任务，请先处理。") }
        busy = true; restoreCancelled = false; defer { busy = false }
        _ = try await tool("init")
        return try await maintenanceTool("backup-file", body)
    }
    func localConfiguration(_ command: String, _ body: [String: Any]) async throws -> Data {
        guard ["agent-profile", "backup-schedule"].contains(command), !busy, recovery == nil else { throw DesktopFailure(message: "已有维护任务或命令无效。") }
        busy = true; restoreCancelled = false; defer { busy = false }
        return try await maintenanceTool(command, body)
    }
    func tailscaleAccess(_ body: [String: Any]) async throws -> Data { guard !busy && recovery == nil else { throw DesktopFailure(message: "已有维护任务。") }; busy = true; restoreCancelled = false; defer { busy = false }; return try await maintenanceTool("tailscale-access", body) }
    func settingsTransfer(_ body: [String: Any]) async throws -> Data {
        guard !busy && recovery == nil else { throw DesktopFailure(message: "已有维护任务。") }; busy = true; restoreCancelled = false; defer { busy = false }; return try await maintenanceTool("settings-transfer", body)
    }
    func settingsPreview(_ body: [String: Any]) async throws -> Data {
        guard !busy && recovery == nil else { throw DesktopFailure(message: "已有维护任务。") }
        busy = true; restoreCancelled = false; defer { busy = false }
        return try await maintenanceTool("settings-preview", body)
    }
    func applyNodeSettings(_ body: [String: Any], imported: Bool = false) async throws {
        guard !busy && recovery == nil && phase != .external else { throw DesktopFailure(message: "请先停止外部实例或完成维护任务。") }
        let restart = ownsProcess
        busy = true; restoreCancelled = false
        do {
            if restart { await stop() }
            guard !ownsProcess else { throw DesktopFailure(message: "原进程尚未退出。") }
            _ = try await maintenanceTool(imported ? "settings-import-apply" : "settings-apply", body)
            try await readDescription(); busy = false
            if restart { await start(); guard ownsProcess && available else { throw DesktopFailure(message: "配置已保存，但节点未能重新启动。请核对端口和日志后重试启动。") } }
        } catch { busy = false; throw error }
    }
    func restore(_ backup: URL, databaseHash: String) async {
        if !FileManager.default.fileExists(atPath: home.appendingPathComponent("gateway.env").path) { await start() }
        else if !ownsProcess { let ready = await probe(); if !ready { await start() } }
        guard !busy else { return }; busy = true; restoreCancelled = false
        defer { busy = false }
        do {
            guard let original = process, original.isRunning, await probe(), let originalDescription = description else { throw DesktopFailure(message: "恢复需要此 App 启动且已核对的原实例；外部实例请由原启动方式停止，再在此启动。") }
            try acquireLock(); let pid = original.processIdentifier
            ownerToken = ""; onUnavailable?(); localUnlockBroker?.close(); localUnlockBroker = nil
            try await stopOwned(original); if process === original { process = nil }
            let result = try await maintenanceTool("restore-begin", ["backupDirectory": backup.standardizedFileURL.path, "expectedBackupDatabaseHash": databaseHash, "expectedInstance": originalDescription.instance, "originalProcessId": pid, "originalExitObserved": true])
            recovery = try JSONDecoder().decode(RestoreJob.self, from: result)
            try await continueRecovery()
        } catch { ownerToken = ""; if let child = process { do { try await stopOwned(child); if process === child { process = nil } } catch { fail(error) } }; try? await readRecovery(); fail(error) }
    }
    func resumeRecovery() async {
        guard !busy else { return }; busy = true; restoreCancelled = false; defer { busy = false }
        do { try acquireLock(); try await readRecovery(); try await continueRecovery() }
        catch { ownerToken = ""; if let child = process { do { try await stopOwned(child); if process === child { process = nil } } catch { fail(error) } }; try? await readRecovery(); fail(error) }
    }
    private func continueRecovery() async throws {
        guard var operation = recovery else { throw DesktopFailure(message: "没有待处理的恢复任务。") }
        onUnavailable?(); ownerToken = ""; phase = .starting
        if ["preparing", "prepared", "selected"].contains(operation.phase) {
            message = "正在核验并准备独立恢复副本；原目录保留。"
            let data = try await maintenanceTool("restore-prepare", nil, ["--operation", operation.id, "--revision", String(operation.revision)])
            operation = try JSONDecoder().decode(RestoreJob.self, from: data); recovery = operation
        }
        guard operation.phase == "started", !restoreCancelled else { throw DesktopFailure(message: "恢复任务尚不能进入受监督启动阶段。") }
        try await readDescription(operation: operation.id)
        guard !(await probe()), !ownsProcess else { throw DesktopFailure(message: "恢复实例已由外部进程运行，不会接管或宣布恢复成功。") }
        let child = try launchOwned(["--restore-operation", operation.id])
        var ready = false
        for _ in 0..<80 { guard child.isRunning, !restoreCancelled else { throw DesktopFailure(message: "恢复子进程未能就绪。") }; if await probe() { ready = true; break }; try await Task.sleep(nanoseconds: 250_000_000) }
        guard ready else { throw DesktopFailure(message: "恢复实例启动超时，现场已保留。") }
        let data = try await maintenanceTool("restore-verify", ["id": operation.id, "revision": operation.revision])
        guard try JSONDecoder().decode(RestoreJob.self, from: data).phase == "verified" else { throw DesktopFailure(message: "恢复身份与锁定隔离状态尚未核实。") }
        recovery = nil; try await readDescription(); phase = .ready; try rememberStart(true); beginMonitoring()
        message = "恢复副本已核验并启动；仍需独立恢复口令，旧授权与作业保持隔离。"
    }
    func rollbackRecovery() async {
        guard !busy && !ownsProcess else { return }; busy = true; restoreCancelled = false; defer { busy = false }
        do { try acquireLock(); try await readRecovery(); guard let operation = recovery else { throw DesktopFailure(message: "没有恢复任务。") }; _ = try await maintenanceTool("restore-rollback", ["id": operation.id, "revision": operation.revision]); recovery = nil; try await readDescription(); phase = .stopped; message = "已选回原配置，恢复副本仍保留；请明确启动原实例。" }
        catch { fail(error) }
    }

}
