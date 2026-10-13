import XCTest
import UIKit
import ImageIO
import UniformTypeIdentifiers
@testable import Octoooo

@MainActor
final class HomePhotoImportTests: XCTestCase {
    private func root() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString) }
    private func waitUntil(_ condition: @escaping @MainActor () -> Bool) async throws {
        for _ in 0..<200 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTFail("Import did not reach the expected state")
    }
    func testDownsamplesAndAppliesOrientationForJPEGAndHEIC() throws {
        let root = root()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let image = UIGraphicsImageRenderer(size: CGSize(width: 4000, height: 2000), format: format).image { context in
            UIColor.red.setFill(); context.fill(CGRect(x: 0, y: 0, width: 4000, height: 2000))
        }
        for type in [UTType.jpeg, .heic] {
            let source = root.appendingPathComponent("source.\(type.preferredFilenameExtension!)")
            let destination = try XCTUnwrap(CGImageDestinationCreateWithURL(source as CFURL, type.identifier as CFString, 1, nil))
            CGImageDestinationAddImage(destination, image.cgImage!, [kCGImagePropertyOrientation: 6] as CFDictionary)
            XCTAssertTrue(CGImageDestinationFinalize(destination))
            let data = try HomePhotoPreparation.prepare(source)
            let decoded = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
            XCTAssertEqual(CGImageSourceGetType(decoded) as String?, UTType.jpeg.identifier)
            let properties = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(decoded, 0, nil) as? [CFString: Any])
            XCTAssertEqual(properties[kCGImagePropertyPixelWidth] as? Int, 1280)
            XCTAssertEqual(properties[kCGImagePropertyPixelHeight] as? Int, 2560)
            XCTAssertNil(properties[kCGImagePropertyGPSDictionary])
        }
        let corrupt = root.appendingPathComponent("corrupt.jpg")
        try Data("not an image".utf8).write(to: corrupt)
        XCTAssertThrowsError(try HomePhotoPreparation.prepare(corrupt))
    }
    func testPartialFailureContinuesAndWritesUniqueFiles() async throws {
        let root = root(); defer { try? FileManager.default.removeItem(at: root) }
        let importer = HomePhotoImport()
        let good = HomePhotoRequest { completion in
            completion(.success(Data([1, 2, 3]))); return Progress(totalUnitCount: 1)
        }
        let bad = HomePhotoRequest { completion in
            completion(.failure(HomePhotoPreparation.Failure.decode)); return Progress(totalUnitCount: 1)
        }
        var saved: [URL] = []
        importer.start([good, bad, good], destination: root) { saved.append($0) }
        try await waitUntil { !importer.running }
        XCTAssertEqual(saved.count, 2)
        XCTAssertNotEqual(saved[0], saved[1])
        XCTAssertEqual(try Data(contentsOf: saved[0]), Data([1, 2, 3]))
        XCTAssertTrue(importer.message.contains("1 张失败"))
    }
    func testCancelIgnoresLateCompletionAndAllowsRetry() async throws {
        let root = root(); defer { try? FileManager.default.removeItem(at: root) }
        let importer = HomePhotoImport()
        var callback: HomePhotoRequest.Completion?
        let progress = Progress(totalUnitCount: 1)
        let stalled = HomePhotoRequest { completion in callback = completion; return progress }
        var saved = 0
        importer.start([stalled], destination: root) { _ in saved += 1 }
        importer.cancel()
        XCTAssertTrue(progress.isCancelled)
        callback?(.success(Data([9])))
        let retry = HomePhotoRequest { completion in
            completion(.success(Data([2]))); return Progress(totalUnitCount: 1)
        }
        importer.start([retry], destination: root) { _ in saved += 1 }
        try await waitUntil { !importer.running }
        XCTAssertEqual(saved, 1)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).count, 1)
    }
    func testTimeoutStopsBatchWithoutRequiringProviderCallback() async throws {
        let root = root()
        let importer = HomePhotoImport(timeoutSeconds: 0.02)
        let progress = Progress(totalUnitCount: 1)
        var loads = 0
        let stalled = HomePhotoRequest { _ in loads += 1; return progress }
        importer.start([stalled, stalled], destination: root) { _ in XCTFail("Timed out request saved") }
        try await waitUntil { !importer.running }
        XCTAssertTrue(progress.isCancelled)
        XCTAssertEqual(loads, 1)
        XCTAssertTrue(importer.message.contains("2 张失败"))
        XCTAssertTrue(importer.message.contains("加载超时"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.path))
    }
    func testRealFileProviderLoadsAndSavesJPEG() async throws {
        let root = root()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let input = root.appendingPathComponent("fixture.png")
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let image = UIGraphicsImageRenderer(size: CGSize(width: 64, height: 32), format: format).image { context in
            UIColor.blue.setFill(); context.fill(CGRect(x: 0, y: 0, width: 64, height: 32))
        }
        try XCTUnwrap(image.pngData()).write(to: input)
        let provider = try XCTUnwrap(NSItemProvider(contentsOf: input))
        let importer = HomePhotoImport()
        var saved: URL?
        importer.start([HomePhotoRequest(provider: provider)], destination: root.appendingPathComponent("output")) { saved = $0 }
        try await waitUntil { !importer.running }
        let url = try XCTUnwrap(saved)
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(url as CFURL, nil))
        XCTAssertEqual(CGImageSourceGetType(source) as String?, UTType.jpeg.identifier)
        XCTAssertEqual(importer.message, "已导入 1 张")
    }
    func testWriteFailureIsReported() async throws {
        let root = root(); defer { try? FileManager.default.removeItem(at: root) }
        try Data([0]).write(to: root) // A file cannot be used as a destination directory.
        let importer = HomePhotoImport()
        let good = HomePhotoRequest { completion in
            completion(.success(Data([1]))); return Progress(totalUnitCount: 1)
        }
        importer.start([good], destination: root) { _ in XCTFail("Write should fail") }
        try await waitUntil { !importer.running }
        XCTAssertTrue(importer.message.contains("1 张失败"))
    }
}
