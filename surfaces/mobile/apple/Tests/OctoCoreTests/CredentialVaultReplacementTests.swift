import XCTest
import Security
@testable import OctoCore

final class CredentialVaultReplacementTests: XCTestCase {
    func testFailedUpdateKeepsPreviousCredential() {
        var stored = "previous"
        var addCalled = false
        XCTAssertThrowsError(try CredentialVault.replaceCredential(update: {
            errSecNotAvailable
        }, add: {
            addCalled = true
            stored = "replacement"
            return errSecSuccess
        }))
        XCTAssertEqual(stored, "previous")
        XCTAssertFalse(addCalled)
    }

    func testFirstSaveAndConcurrentInsertion() throws {
        var stored: String?
        var firstUpdate = true
        try CredentialVault.replaceCredential(update: {
            if firstUpdate { firstUpdate = false; return errSecItemNotFound }
            stored = "replacement"
            return errSecSuccess
        }, add: {
            stored = "concurrent"
            return errSecDuplicateItem
        })
        XCTAssertEqual(stored, "replacement")

        stored = nil
        try CredentialVault.replaceCredential(update: { errSecItemNotFound }, add: {
            stored = "initial"
            return errSecSuccess
        })
        XCTAssertEqual(stored, "initial")
    }
}
