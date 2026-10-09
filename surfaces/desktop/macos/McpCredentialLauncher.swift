import Foundation
import Security
import CryptoKit
import Darwin

// Separate signed executable. External MCP stdin/stdout are inherited unchanged;
// socket descriptor 3 is private to this exact packaged child and its addon.
@main enum McpCredentialLauncher {
    enum Failure: Error { case unavailable, transport }
    static func validateCode(_ url: URL, requirement: String? = nil) throws {
        var code: SecStaticCode?; var req: SecRequirement?
        guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let code else { throw Failure.unavailable }
        if let requirement { guard SecRequirementCreateWithString(requirement as CFString, [], &req) == errSecSuccess else { throw Failure.unavailable } }
        guard SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), req) == errSecSuccess else { throw Failure.unavailable }
    }
    static func digest(_ url: URL) throws -> String { SHA256.hash(data: try Data(contentsOf: url)).map { String(format: "%02x", $0) }.joined() }
    static func transfer(_ fd: Int32, _ data: inout Data, write: Bool) throws {
        let deadline = ProcessInfo.processInfo.systemUptime + 20
        var offset = 0
        while offset < data.count {
            let remaining = Int32((deadline - ProcessInfo.processInfo.systemUptime) * 1000)
            guard remaining > 0 else { throw Failure.transport }
            var p = pollfd(fd: fd, events: Int16(write ? POLLOUT : POLLIN), revents: 0)
            let ready = poll(&p, 1, remaining)
            if ready < 0 && errno == EINTR { continue }
            guard ready > 0 else { throw Failure.transport }
            let count = data.count - offset
            let n = data.withUnsafeMutableBytes { raw in write ? Darwin.write(fd, raw.baseAddress!.advanced(by: offset), count) : Darwin.read(fd, raw.baseAddress!.advanced(by: offset), count) }
            if n < 0 && (errno == EINTR || errno == EAGAIN) { continue }
            guard n > 0 else { throw Failure.transport }; offset += n
        }
    }
    static func main() {
        do { try run() } catch { fputs("Anyvia signed MCP credential host unavailable; pending operation may be unknown.\n", stderr); exit(78) }
    }
    static func run() throws {
        umask(0o077)
        let bundle = Bundle.main
        guard let ownResources = bundle.resourceURL else { throw Failure.unavailable }
        try validateCode(bundle.bundleURL)
        let appResources = bundle.bundleURL.deletingLastPathComponent()
        let outer = appResources.deletingLastPathComponent().deletingLastPathComponent()
        try validateCode(outer)
        let raw = try Data(contentsOf: ownResources.appendingPathComponent("mcp-package.json"))
        guard raw.count <= 4096, let manifest = try JSONSerialization.jsonObject(with: raw) as? [String:String], Set(manifest.keys) == ["nodeSHA256", "scriptSHA256", "addonSHA256", "helperSHA256", "helperRequirement"] else { throw Failure.unavailable }
        let node = appResources.appendingPathComponent("node/bin/node"), script = appResources.appendingPathComponent("gateway/runtime/cli.mjs"), addon = appResources.appendingPathComponent("gateway/runtime/mcp-private-channel.node")
        guard try digest(node) == manifest["nodeSHA256"], try digest(script) == manifest["scriptSHA256"], try digest(addon) == manifest["addonSHA256"] else { throw Failure.unavailable }
        try validateCode(node); try validateCode(addon)
        let args = Array(CommandLine.arguments.dropFirst())
        guard args.count <= 32, let command = args.first, ["mcp-stdio", "mcp-profile-create", "mcp-login", "mcp-status", "mcp-logout", "mcp-cleanup"].contains(command), args.allSatisfy({ $0.utf8.count <= 4096 }) else { throw Failure.unavailable }
        let helper = LocalUnlockHelperClient(executable: ownResources.appendingPathComponent("McpCredentialHelper.app/Contents/MacOS/AnyviaMcpCredentialHelper"), sha256: manifest["helperSHA256"]!, codeRequirement: manifest["helperRequirement"]!)
        var pair: [Int32] = [0,0]; guard socketpair(AF_UNIX, SOCK_STREAM, 0, &pair) == 0 else { throw Failure.transport }
        defer { close(pair[0]); close(pair[1]) }
        var one: Int32 = 1
        guard setsockopt(pair[0], SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size)) == 0 else { throw Failure.transport }
        _ = fcntl(pair[0], F_SETFD, FD_CLOEXEC); _ = fcntl(pair[1], F_SETFD, FD_CLOEXEC)
        var actions: posix_spawn_file_actions_t?; posix_spawn_file_actions_init(&actions)
        defer { posix_spawn_file_actions_destroy(&actions) }
        posix_spawn_file_actions_adddup2(&actions, pair[1], 3)
        if pair[0] != 3 { posix_spawn_file_actions_addclose(&actions, pair[0]) }
        if pair[1] != 3 { posix_spawn_file_actions_addclose(&actions, pair[1]) }
        let allowed = ["HOME", "LANG", "ANYVIA_MCP_CREDENTIAL_REF", "ANYVIA_MCP_RESOURCE", "ANYVIA_MCP_ACCESS_TOKEN", "ANYVIA_MCP_LOOPBACK_DEVELOPMENT"]
        let environment = ["PATH=/usr/bin:/bin"] + allowed.compactMap { key in ProcessInfo.processInfo.environment[key].map { key + "=" + $0 } }
        let argv = ([node.path, script.path] + args).map { strdup($0) } + [nil], envp = environment.map { strdup($0) } + [nil]
        defer { argv.forEach { free($0) }; envp.forEach { free($0) } }
        var pid: pid_t = 0
        let rc = argv.withUnsafeBufferPointer { a in envp.withUnsafeBufferPointer { e in posix_spawn(&pid, node.path, &actions, nil, a.baseAddress!, e.baseAddress!) } }
        guard rc == 0 else { throw Failure.unavailable }
        close(pair[1]); pair[1] = -1
        var childStatus: Int32 = 0
        defer { if waitpid(pid, &childStatus, WNOHANG) == 0 { kill(pid, SIGTERM); usleep(100_000); if waitpid(pid, &childStatus, WNOHANG) == 0 { kill(pid, SIGKILL); _ = waitpid(pid, &childStatus, 0) } } }
        while true {
            var pending = pollfd(fd: pair[0], events: Int16(POLLIN), revents: 0)
            let event = poll(&pending, 1, 500)
            if waitpid(pid, &childStatus, WNOHANG) == pid { exit(mcpChildExitCode(childStatus)) }
            if event < 0 && errno == EINTR { continue }
            guard event >= 0 else { throw Failure.transport }; if event == 0 { continue }
            var header = Data(count: 4); try transfer(pair[0], &header, write: false)
            let length = header.reduce(0) { ($0 << 8) | Int($1) }
            guard length > 0 && length <= 4096 else { throw Failure.transport }
            var request = Data(count: length); try transfer(pair[0], &request, write: false)
            let done = DispatchSemaphore(value: 0); var reply: Result<Data, Error>?
            helper.perform(request) { reply = $0; done.signal() }
            guard done.wait(timeout: .now() + 20) == .success, var response = try reply?.get(), response.count <= 1024 else { throw Failure.transport }
            var size = UInt32(response.count).bigEndian
            var prefix = withUnsafeBytes(of: &size) { Data($0) }
            try transfer(pair[0], &prefix, write: true); try transfer(pair[0], &response, write: true)
            request.resetBytes(in: 0..<request.count); response.resetBytes(in: 0..<response.count)
        }
    }
}
