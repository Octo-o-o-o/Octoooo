import Darwin

@main enum ProcessExitProbe {
    static func child(_ arguments: [String], signal: Int32? = nil) -> Int32 {
        let argv = arguments.map { strdup($0) } + [nil]
        let env = [strdup("PATH=/usr/bin:/bin"), nil]
        defer { argv.forEach { free($0) }; env.forEach { free($0) } }
        var pid: pid_t = 0
        let result = argv.withUnsafeBufferPointer { a in
            env.withUnsafeBufferPointer { e in posix_spawn(&pid, arguments[0], nil, nil, a.baseAddress!, e.baseAddress!) }
        }
        guard result == 0 else { exit(70) }
        if let signal { guard kill(pid, signal) == 0 else { exit(71) } }
        var status: Int32 = 0
        while waitpid(pid, &status, 0) != pid { if errno != EINTR { exit(72) } }
        return status
    }
    static func main() {
        let cases: [(String, Int32, Int32)] = [
            ("exit0", child(["/bin/sh", "-c", "exit 0"]), 0),
            ("exit7", child(["/bin/sh", "-c", "exit 7"]), 7),
            ("SIGTERM", child(["/bin/sleep", "10"], signal: SIGTERM), 143),
            ("SIGKILL", child(["/bin/sleep", "10"], signal: SIGKILL), 137)
        ]
        var failed = false
        for (name, status, expected) in cases {
            let actual = mcpChildExitCode(status)
            print("{\"case\":\"\(name)\",\"waitStatus\":\(status),\"actual\":\(actual),\"expected\":\(expected)}")
            if actual != expected { failed = true }
        }
        exit(failed ? 1 : 0)
    }
}
