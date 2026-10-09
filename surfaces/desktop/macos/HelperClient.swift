import Foundation
import CryptoKit
import Security
import Darwin

// Link this into signed Anyvia.app, NOT into the generic Node Gateway process.
// Constructor values come from a signed, generated package manifest, never HTTP/env.
final class LocalUnlockHelperClient {
    private let executable: URL
    private let expectedDigest: String
    private let requirement: String
    private let queue = DispatchQueue(label: "com.anyvia.local-unlock.helper")
    init(executable: URL, sha256: String, codeRequirement: String) {
        self.executable = executable; expectedDigest = sha256; requirement = codeRequirement
    }
    private func verify() throws {
        guard executable.isFileURL, expectedDigest.count == 64, !requirement.isEmpty else { throw Failure.unavailable }
        let attrs = try FileManager.default.attributesOfItem(atPath: executable.path)
        guard attrs[.type] as? FileAttributeType == .typeRegular else { throw Failure.unavailable }
        // Code validity remains required: a matching hash alone is not signing authorization.
        let data = try Data(contentsOf: executable, options: .mappedIfSafe)
        let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard digest == expectedDigest else { throw Failure.unavailable }
        var code: SecStaticCode?; var req: SecRequirement?
        guard SecStaticCodeCreateWithPath(executable as CFURL, [], &code) == errSecSuccess,
              SecRequirementCreateWithString(requirement as CFString, [], &req) == errSecSuccess,
              let code, let req, SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), req) == errSecSuccess else { throw Failure.unavailable }
    }
    enum Failure: Error { case unavailable, invalidRequest, invalidResponse, unknownOutcome }
    // Work executes off the UI queue. Transport has exactly one bounded request and response.
    // A timeout is unknown for writes: caller's prepared ledger remains until reconciled.
    func perform(_ request: Data, completion: @escaping (Result<Data, Error>) -> Void) {
        queue.async {
            do {
                guard request.count > 0 && request.count <= 4096 else { throw Failure.invalidRequest }
                try self.verify()
                let process = Process(), input = Pipe(), output = Pipe()
                process.executableURL = self.executable; process.arguments = []
                process.environment = ["PATH": "/usr/bin:/bin"]
                process.standardInput = input; process.standardOutput = output
                process.standardError = FileHandle.nullDevice
                let exited = DispatchSemaphore(value: 0)
                process.terminationHandler = { _ in exited.signal() }
                try process.run()
                defer {
                    try? input.fileHandleForWriting.close(); try? output.fileHandleForReading.close()
                    if process.isRunning { process.terminate(); if exited.wait(timeout: .now() + 1) == .timedOut { kill(process.processIdentifier, SIGKILL); _ = exited.wait(timeout: .now() + 2) } }
                }
                var liveCode: SecCode?; var liveRequirement: SecRequirement?
                guard SecRequirementCreateWithString(self.requirement as CFString, [], &liveRequirement) == errSecSuccess,
                      SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: process.processIdentifier] as CFDictionary, [], &liveCode) == errSecSuccess,
                      let liveCode, let liveRequirement, SecCodeCheckValidity(liveCode, SecCSFlags(rawValue: kSecCSStrictValidate), liveRequirement) == errSecSuccess else { throw Failure.unavailable }
                try input.fileHandleForWriting.write(contentsOf: request)
                try input.fileHandleForWriting.close()
                if exited.wait(timeout: .now() + 17) == .timedOut {
                    process.terminate()
                    // Do not report operation cancelled/removed; retain unknown-outcome ledger.
                    throw Failure.unknownOutcome
                }
                // Native helper writes <=1024 bytes, so cannot fill its pipe before exit.
                let response = try output.fileHandleForReading.read(upToCount: 1025) ?? Data()
                guard response.count > 0 && response.count <= 1024 else { throw Failure.invalidResponse }
                guard let value = try JSONSerialization.jsonObject(with: response) as? [String:Any], value["version"] as? Int == 1 else { throw Failure.invalidResponse }
                completion(.success(response))
            } catch { completion(.failure(error)) }
        }
    }
}
