"""Exercise actual Swift clear/disable bodies with synthetic network and vault."""
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = (root / 'mobile/apple/App/SurfaceStore.swift').read_text()

def method(name):
    start = source.index('    func ' + name + '(')
    opening = source.index('{', start)
    depth = 1
    end = opening + 1
    while depth:
        depth += (source[end] == '{') - (source[end] == '}')
        end += 1
    return source[start:end]

fixture = r'''
import Foundation
struct DeviceCredentials { let deviceID: String }
@MainActor enum CredentialVault { static var cleared = false; static func clear() { cleared = true } }
@MainActor final class Gate {
  var waiting = false
  var resume: CheckedContinuation<Void, Never>?
  func wait() async { waiting = true; await withCheckedContinuation { resume = $0 } }
  func open() { resume?.resume(); resume = nil }
}
@MainActor final class Fixture {
  var session = 0; var credentials: DeviceCredentials? = DeviceCredentials(deviceID:"old")
  var endpoint: String? = "synthetic"; var items = ["old-content"]
  var status = "connected"; var pushStatus = ""; var pushToken: String? = "synthetic"
  var agentConversationID: String? = "old-conversation"
  var pushOperation: Task<Void, Never>?; var stopNotifications: (() -> Void)?
  var deletes: [String] = []; let gate = Gate()
  func stop() { session += 1; items = [] }
  func pushRequest(_ binding: DeviceCredentials, method: String) async throws -> Data {
    deletes.append(binding.deviceID); await gate.wait(); return Data()
  }
METHODS
}
@main struct Run {
  @MainActor static func main() async {
    let f = Fixture()
    let clear = Task { await f.clearPairing() }
    while !f.gate.waiting { await Task.yield() }
    precondition(f.items.isEmpty && f.credentials == nil && f.agentConversationID == nil && CredentialVault.cleared,
                 "local pairing must clear before the network completes")
    f.credentials = DeviceCredentials(deviceID:"new"); f.items = ["new-content"]
    f.gate.open(); await clear.value
    precondition(f.credentials?.deviceID == "new" && f.items == ["new-content"], "late cleanup cleared new session")
    precondition(f.deletes == ["old"], "DELETE must use old binding")
    print("PASS: actual Swift clear/disable/disconnect bodies; local-first, original binding, late cleanup isolation; no provider")
  }
}
'''.replace('METHODS', '\n'.join(method(n) for n in ['clearPairing', 'disconnect', 'disablePush']))
with tempfile.TemporaryDirectory(prefix='octoooo-clear-') as directory:
    path = Path(directory)
    (path / 'main.swift').write_text(fixture)
    subprocess.run(['swiftc', '-parse-as-library', str(path / 'main.swift'), '-o', str(path / 'test')], check=True)
    subprocess.run([str(path / 'test')], check=True, timeout=20)
