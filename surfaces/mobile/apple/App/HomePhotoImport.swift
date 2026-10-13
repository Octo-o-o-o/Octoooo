#if os(iOS)
import PhotosUI
import SwiftUI
import ImageIO
import UniformTypeIdentifiers
import OctoCore

/// The app owns the sheet and its close button even while the Photos service is loading.
struct HomePhotoPicker: UIViewControllerRepresentable {
    var complete: ([HomePhotoRequest]) -> Void

    func makeUIViewController(context: Context) -> PHPickerViewController {
        // No PHPhotoLibrary fetch or full-library authorization is needed.
        var configuration = PHPickerConfiguration()
        configuration.filter = .images
        configuration.selectionLimit = DisplayAmbient.photoMax
        configuration.preferredAssetRepresentationMode = .current
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: PHPickerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(complete: complete) }

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let complete: ([HomePhotoRequest]) -> Void
        init(complete: @escaping ([HomePhotoRequest]) -> Void) { self.complete = complete }
        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            complete(results.map { HomePhotoRequest(provider: $0.itemProvider) })
        }
    }
}

struct HomePhotoRequest {
    typealias Completion = @Sendable (Result<Data, Error>) -> Void
    var load: (@escaping Completion) -> Progress

    init(load: @escaping (@escaping Completion) -> Progress) { self.load = load }
    init(provider: NSItemProvider) {
        load = { completion in
            // File URLs are valid only inside this provider callback. ImageIO downsamples
            // on the provider's internal queue; original image bytes never enter UI state.
            provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, error in
                if let error { completion(.failure(error)); return }
                guard let url else { completion(.failure(HomePhotoPreparation.Failure.decode)); return }
                completion(Result { try HomePhotoPreparation.prepare(url) })
            }
        }
    }
}

enum HomePhotoPreparation {
    enum Failure: Error { case decode, encode }
    static func prepare(_ url: URL) throws -> Data {
        try autoreleasepool {
            guard let source = CGImageSourceCreateWithURL(url as CFURL,
                [kCGImageSourceShouldCache: false] as CFDictionary) else { throw Failure.decode }
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 2560,
                kCGImageSourceShouldCacheImmediately: true
            ]
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
            else { throw Failure.decode }
            let output = NSMutableData()
            guard let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil)
            else { throw Failure.encode }
            CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
            guard CGImageDestinationFinalize(destination), output.length > 0 else { throw Failure.encode }
            return output as Data
        }
    }
}

@MainActor
final class HomePhotoImport: ObservableObject {
    @Published private(set) var running = false
    @Published private(set) var message = ""
    @Published private(set) var progress: Progress?
    private var pending: [HomePhotoRequest] = []
    private var timeout: Task<Void, Never>?
    private var generation = UUID()
    private var total = 0
    private var imported = 0
    private var failed = 0
    private var failureHint = ""
    private var destination: URL?
    private var onImported: ((URL) -> Void)?
    private let timeoutSeconds: Double

    init(timeoutSeconds: Double = 120) { self.timeoutSeconds = timeoutSeconds }

    func start(_ requests: [HomePhotoRequest], destination: URL, onImported: @escaping (URL) -> Void) {
        guard !running, !requests.isEmpty else { return }
        pending = Array(requests.prefix(DisplayAmbient.photoMax))
        total = pending.count; imported = 0; failed = 0; failureHint = ""
        self.destination = destination; self.onImported = onImported
        running = true
        next()
    }

    func cancel() {
        guard running else { return }
        invalidate()
        pending = []; running = false; onImported = nil
        message = "已取消；已导入 \(imported) 张"
    }

    private func invalidate() {
        generation = UUID()
        progress?.cancel(); progress = nil
        timeout?.cancel(); timeout = nil
    }

    private func next() {
        invalidate()
        guard !pending.isEmpty else {
            running = false; onImported = nil
            message = "已导入 \(imported) 张" + (failed > 0 ? "，\(failed) 张失败；\(failureHint)" : "")
            return
        }
        let request = pending.removeFirst()
        let id = generation
        message = "正在导入 \(imported + failed + 1)/\(total)；iCloud 照片可能需要下载"
        progress = request.load { [weak self] result in
            Task { @MainActor in self?.loaded(result, generation: id) }
        }
        timeout = Task { [weak self, timeoutSeconds] in
            do { try await Task.sleep(for: .seconds(timeoutSeconds)) } catch { return }
            guard let self, self.running, self.generation == id else { return }
            // Stop the batch rather than waiting another two minutes for every offline item.
            self.failureHint = "照片加载超时，请检查网络后重试"
            self.failed += self.pending.count + 1
            self.pending = []
            self.next()
        }
    }

    private func loaded(_ result: Result<Data, Error>, generation id: UUID) {
        guard running, generation == id, let destination else { return }
        invalidate() // Ignore duplicate/late provider callbacks, including after timeout.
        let saveID = generation
        guard case .success(let data) = result else {
            failureHint = "照片读取失败；请重试，iCloud 照片需保持网络连接"
            failed += 1; next(); return
        }
        message = "正在保存 \(imported + failed + 1)/\(total)"
        Task {
            let saved = await Task.detached(priority: .utility) {
                Result { () throws -> URL in
                    try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
                    let url = destination.appendingPathComponent("photo-\(UUID().uuidString.lowercased()).jpg")
                    try data.write(to: url, options: .atomic)
                    return url
                }
            }.value
            guard running, generation == saveID else {
                if case .success(let url) = saved {
                    _ = await Task.detached(priority: .utility) { try? FileManager.default.removeItem(at: url) }.value
                }
                return
            }
            switch saved {
            case .success(let url): imported += 1; onImported?(url)
            case .failure:
                failureHint = "照片保存失败，请检查可用存储空间后重试"
                failed += 1
            }
            next()
        }
    }
}
#endif
