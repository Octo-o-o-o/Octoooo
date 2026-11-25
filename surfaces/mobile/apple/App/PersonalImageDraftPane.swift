#if os(iOS)
import SwiftUI
import UniformTypeIdentifiers
import AVFoundation
import UIKit

struct PersonalImageDraftPane: View {
    @ObservedObject var store: SurfaceStore
    let permissionID: String
    let onEdit: () -> Void
    @State private var importing = false
    @State private var camera = false
    @State private var cameraDraft = UUID()
    @State private var cameraStatus = ""
    @Environment(\.scenePhase) private var scenePhase
    @State private var uploadConsent = false
    @State private var policyID = ""
    @State private var revisedText = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Button {
                    onEdit()
                    let draft = store.personalInputDraftID
                    Task { @MainActor in
                        guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
                            cameraStatus = "此设备没有可用相机，请选择本机图片"
                            return
                        }
                        let allowed = await AVCaptureDevice.requestAccess(for: .video)
                        guard scenePhase == .active, store.personalInputDraftID == draft else { return }
                        if allowed {
                            cameraDraft = draft
                            camera = true
                        } else {
                            cameraStatus = "相机权限未允许，可在系统设置开启或选择图片"
                        }
                    }
                } label: {
                    Label("拍照", systemImage: "camera")
                }
                .buttonStyle(.bordered)
                .disabled(store.personalInputBusy || store.personalInputHasRequest || store.personalMediaBusy || store.personalMediaReference != nil)
                .accessibilityIdentifier("personal-image-camera")

                Button {
                    importing = true
                    onEdit()
                } label: {
                    Label("选择图片", systemImage: "photo")
                }
                .buttonStyle(.bordered)
                .disabled(store.personalInputBusy || store.personalInputHasRequest || store.personalMediaBusy || store.personalMediaReference != nil)
                .accessibilityIdentifier("personal-image-pick")

                if store.personalMediaReference != nil {
                    Button("恢复原图") { store.restorePersonalMedia() }
                        .buttonStyle(.borderless)
                        .disabled(store.personalMediaBusy || store.personalInputBusy)
                }
            }

            if !cameraStatus.isEmpty {
                Text(cameraStatus)
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)
            }
            if store.personalMediaBusy || store.personalMediaReference != nil || store.personalMediaStatus.contains("未完成") || store.personalMediaStatus.contains("无法") {
                Text(store.personalMediaStatus)
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)
            }

            if let bytes = store.personalMediaPreview, let preview = UIImage(data: bytes) {
                Image(uiImage: preview)
                    .resizable()
                    .scaledToFit()
                    .frame(maxHeight: 220)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .accessibilityLabel("去除原位置元数据后的实际上传图片预览")
            }

            if let ref = store.personalMediaReference {
                Text("JPEG · \(ref.byteLength) 字节 · SHA256 \(ref.sha256.prefix(12))")
                    .font(.caption2)
                    .foregroundStyle(AnyviaTheme.muted)

                HStack(spacing: 8) {
                    TextField("补充或修改图片说明", text: $revisedText, axis: .vertical)
                        .lineLimit(1...3)
                        .padding(10)
                        .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    Button("另存新稿") {
                        store.continuePersonalImageDraft(revisedText)
                        revisedText = ""
                        onEdit()
                    }
                    .buttonStyle(.bordered)
                    .disabled(revisedText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.personalInputBusy || store.personalMediaBusy || store.personalInputHasRequest)
                }

                HStack(spacing: 10) {
                    Button("读取上传许可") {
                        store.refreshPersonalMediaPolicies(permissionID: permissionID)
                        policyID = ""
                        uploadConsent = false
                    }
                    .buttonStyle(.bordered)
                    .disabled(permissionID.isEmpty || store.personalMediaBusy || !store.connected)

                    if store.personalMediaUpload != nil {
                        Button("核对上传状态") { store.reconcilePersonalMedia() }
                            .buttonStyle(.borderless)
                            .disabled(store.personalMediaBusy || !store.connected)
                    }
                }

                if !store.personalMediaPolicies.isEmpty {
                    Picker("上传许可", selection: $policyID) {
                        Text("请选择").tag("")
                        ForEach(store.personalMediaPolicies, id: \.id) { policy in
                            Text("上限 \(policy.upload.maxItemBytes / 1024) KB").tag(policy.id)
                        }
                    }
                    Toggle("确认上传转换后的图片", isOn: $uploadConsent)
                        .font(.subheadline)
                    Button("上传图片") {
                        store.uploadPersonalMedia(permissionID: permissionID, policyID: policyID)
                        uploadConsent = false
                    }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .disabled(!uploadConsent || policyID.isEmpty || store.personalMediaBusy || store.personalMediaUpload != nil || !store.connected)
                }

                if store.personalMediaUpload?.state == "ready" {
                    Button("读取图片接收范围") {
                        store.refreshPersonalMediaContexts(permissionID: permissionID)
                    }
                    .buttonStyle(.bordered)
                    .disabled(store.personalMediaBusy || !store.connected)

                    if !store.personalMediaContexts.isEmpty {
                        Picker("图片接收范围", selection: $store.personalMediaContextID) {
                            Text("尚未选择").tag("")
                            ForEach(store.personalMediaContexts, id: \.id) { context in
                                Text("\(context.recipientId) · \(context.processingPurpose)").tag(context.id)
                            }
                        }
                    }
                }
            }
        }
        .fullScreenCover(isPresented: $camera) {
            PersonalCameraCapture { data in
                camera = false
                if scenePhase == .active, store.personalInputDraftID == cameraDraft, let data {
                    store.importPersonalImageData(data)
                }
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active {
                camera = false
                uploadConsent = false
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.png, .jpeg]) { result in
            if case .success(let url) = result {
                store.importPersonalImage(url)
            }
        }
        .onChange(of: permissionID) { _, _ in
            policyID = ""
            uploadConsent = false
            store.clearPersonalMediaAuthority()
        }
        .onChange(of: store.personalInputDraftID) { _, _ in
            revisedText = store.personalInputText
        }
        .onAppear { revisedText = store.personalInputText }
        .onDisappear { uploadConsent = false }
    }
}

/// System camera only returns explicitly captured pixels; no photo library write or background capture.
private struct PersonalCameraCapture: UIViewControllerRepresentable {
    let complete: (Data?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(complete: complete) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let view = UIImagePickerController()
        view.sourceType = .camera
        view.mediaTypes = [UTType.image.identifier]
        view.delegate = context.coordinator
        return view
    }
    func updateUIViewController(_ view: UIImagePickerController, context: Context) {}
    @MainActor final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let complete: (Data?) -> Void
        init(complete: @escaping (Data?) -> Void) { self.complete = complete }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { complete(nil) }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            complete((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.95))
        }
    }
}
#endif
