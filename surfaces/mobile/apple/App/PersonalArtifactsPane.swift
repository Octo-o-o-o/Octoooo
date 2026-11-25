#if os(iOS)
import SwiftUI
import PDFKit
import UniformTypeIdentifiers
import OctoCore

struct PersonalArtifactsPane: View {
    @ObservedObject var store: SurfaceStore
    @Environment(\.scenePhase) private var phase
    @State private var feedback = ""
    @State private var page = 0
    @State private var systemPreview = false

    private static let shareableTypes: Set<String> = [
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/msword",
        "application/vnd.ms-excel",
        "application/vnd.ms-powerpoint",
        "application/pdf",
        "text/plain",
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .center) {
                Text("共享成果")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(AnyviaTheme.ink)
                Spacer(minLength: 8)
                Button("刷新") {
                    feedback = ""
                    page = 0
                    store.refreshPersonalArtifacts()
                }
                .font(.subheadline)
                .buttonStyle(.borderless)
                .disabled(!store.connected || store.isMock)
            }

            if store.personalArtifacts.isEmpty {
                Text(store.connected && !store.isMock ? "还没有共享给此设备的成果版本。" : "连接网关后可查看已共享的成果版本。")
                    .font(.subheadline)
                    .foregroundStyle(AnyviaTheme.muted)
            } else {
                ForEach(store.personalArtifacts) { artifact in
                    HStack(alignment: .center, spacing: 12) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(artifact.title)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(AnyviaTheme.ink)
                            Text("\(artifact.fileName) · \(artifact.byteLength) 字节 · \(artifact.versionId.prefix(8))")
                                .font(.caption)
                                .foregroundStyle(AnyviaTheme.muted)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 8)
                        Button("查看") {
                            feedback = ""
                            page = 0
                            store.readPersonalArtifact(artifact)
                        }
                        .buttonStyle(.bordered)
                    }
                    .padding(12)
                    .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
            }

            if let artifact = store.personalArtifactSelected, let bytes = store.personalArtifactBytes {
                Divider()
                Text("\(artifact.sourceKind) · SHA256 \(artifact.sha256.prefix(12))")
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)

                if artifact.mimeType.hasPrefix("image/"), let image = UIImage(data: bytes) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 420)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else if artifact.mimeType == "application/pdf", let document = PDFDocument(data: bytes), document.pageCount > 0 {
                    Stepper("第 \(page + 1) / \(document.pageCount) 页", value: $page, in: 0...max(0, document.pageCount - 1))
                        .font(.subheadline)
                    if let image = document.page(at: min(page, document.pageCount - 1))?.thumbnail(of: CGSize(width: 900, height: 1200), for: .mediaBox) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .accessibilityLabel("PDF第\(page + 1)页静态预览")
                    }
                } else if artifact.mimeType.hasPrefix("text/"), let text = String(data: bytes, encoding: .utf8) {
                    ScrollView {
                        Text(String(text.prefix(200_000)))
                            .font(.subheadline)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(maxHeight: 360)
                    .padding(12)
                    .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else {
                    Text("此格式请在电脑端查看。")
                        .font(.subheadline)
                        .foregroundStyle(AnyviaTheme.muted)
                }

                if Self.shareableTypes.contains(artifact.mimeType) {
                    Button("用系统应用打开") { systemPreview = true }
                        .buttonStyle(.bordered)
                }

                if artifact.caseId != nil {
                    HStack(spacing: 8) {
                        TextField("补充反馈备注", text: $feedback, axis: .vertical)
                            .lineLimit(1...4)
                            .padding(10)
                            .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        Button("存为草稿") {
                            store.draftPersonalArtifactFeedback(artifact, instruction: feedback)
                            feedback = ""
                        }
                        .buttonStyle(.bordered)
                        .disabled(feedback.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.personalInputBusy)
                    }
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("personal-device-artifacts")
        .sheet(isPresented: $systemPreview) {
            if let artifact = store.personalArtifactSelected, let bytes = store.personalArtifactBytes {
                PersonalArtifactSystemView(artifact: artifact, bytes: bytes)
            }
        }
        .onAppear {
            if store.connected && !store.isMock { store.refreshPersonalArtifacts() }
        }
        .onChange(of: phase) { _, value in
            if value != .active { store.clearPersonalArtifacts(); feedback = "" }
        }
        .onChange(of: store.connected) { _, value in
            if value && !store.isMock { store.refreshPersonalArtifacts() }
            else if !value { store.clearPersonalArtifacts(); feedback = "" }
        }
        .task(id: store.personalArtifactSelected?.grantId) {
            guard let original = store.personalArtifactSelected else { return }
            let remaining = max(0, original.expiresAt / 1000 - Date().timeIntervalSince1970)
            do {
                try await Task.sleep(for: .seconds(remaining))
                guard store.personalArtifactSelected == original else { return }
                store.clearPersonalArtifacts()
                feedback = ""
            } catch {}
        }
        .onDisappear { store.clearPersonalArtifacts() }
    }
}

private struct PersonalArtifactSystemView: UIViewControllerRepresentable {
    let artifact: PersonalDeviceArtifact
    let bytes: Data
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [Item(artifact: artifact, bytes: bytes)], applicationActivities: nil)
    }
    func updateUIViewController(_ view: UIActivityViewController, context: Context) {}
    @MainActor private final class Item: NSObject, UIActivityItemSource {
        let artifact: PersonalDeviceArtifact
        let bytes: Data
        init(artifact: PersonalDeviceArtifact, bytes: Data) { self.artifact = artifact; self.bytes = bytes }
        nonisolated func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any { Data() as NSData }
        nonisolated func activityViewController(_ controller: UIActivityViewController, itemForActivityType type: UIActivity.ActivityType?) -> Any? {
            guard (try? artifact.validateBytes(bytes)) != nil else { return nil }
            return bytes as NSData
        }
        nonisolated func activityViewController(_ controller: UIActivityViewController, dataTypeIdentifierForActivityType type: UIActivity.ActivityType?) -> String {
            UTType(mimeType: artifact.mimeType)?.identifier ?? UTType.data.identifier
        }
        nonisolated func activityViewController(_ controller: UIActivityViewController, subjectForActivityType type: UIActivity.ActivityType?) -> String {
            artifact.fileName
        }
    }
}
#endif
