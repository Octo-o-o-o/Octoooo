import Foundation
import Security
import LocalAuthentication

// A separate purpose and namespace from MCP and local-unlock credentials.
// The standard login Keychain must be unlocked. No authentication UI is allowed
// in unattended operations; callers report locked/unavailable without fallback.
let args = CommandLine.arguments
guard args.count == 3, ["store", "load", "remove"].contains(args[1]),
      args[2].count == 64, args[2].allSatisfy({ $0.isHexDigit }) else { exit(2) }
let context = LAContext(); context.interactionNotAllowed = true
let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "org.anyvia.backup.phrase.v1", kSecAttrAccount as String: args[2],
    kSecUseAuthenticationContext as String: context]
var status: OSStatus
if args[1] == "store" {
    let bytes = FileHandle.standardInput.readData(ofLength: 4097)
    guard bytes.count >= 12 && bytes.count <= 4096 else { exit(2) }
    var add = query; add[kSecValueData as String] = bytes
    status = SecItemAdd(add as CFDictionary, nil)
} else if args[1] == "load" {
    var get = query; get[kSecReturnData as String] = true; get[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?; status = SecItemCopyMatching(get as CFDictionary, &result)
    if status == errSecSuccess, let data = result as? Data { FileHandle.standardOutput.write(data) }
} else { status = SecItemDelete(query as CFDictionary); if status == errSecItemNotFound { status = errSecSuccess } }
if status != errSecSuccess { FileHandle.standardError.write(Data("Keychain status: \(status)\n".utf8)) }
exit(status == errSecSuccess ? 0 : 1)
