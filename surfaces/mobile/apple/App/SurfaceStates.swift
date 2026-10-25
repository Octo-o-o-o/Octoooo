#if os(iOS)
import SwiftUI
import UIKit

private struct SurfaceSettingsActionKey: EnvironmentKey {
    static let defaultValue: @MainActor @Sendable () -> Void = {}
}
extension EnvironmentValues {
    var openSurfaceSettings: @MainActor @Sendable () -> Void {
        get { self[SurfaceSettingsActionKey.self] }
        set { self[SurfaceSettingsActionKey.self] = newValue }
    }
}

/// A single visual language for absence, access and connection. It never grants access.
struct SurfaceStateCard: View {
    let symbol: String
    let title: String
    let detail: String
    var busy = false
    var actionTitle: String? = nil
    var action: (() -> Void)? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Image(systemName: symbol)
                    .font(.system(size: 23, weight: .medium))
                    .foregroundStyle(Color.accentColor)
                    .frame(width: 48, height: 48)
                    .background(Color.accentColor.opacity(0.10), in: RoundedRectangle(cornerRadius: 14))
                    .accessibilityHidden(true)
                if busy { ProgressView().accessibilityLabel("正在连接") }
                Spacer(minLength: 0)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(title).font(.title3.weight(.semibold)).foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)
                Text(detail).font(.subheadline).foregroundStyle(AnyviaTheme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .lineSpacing(3)
            }
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .controlSize(.large)
                    .accessibilityIdentifier("state-primary-action")
            }
        }
        .padding(22)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 22))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("surface-state-card")
    }
}

struct SurfaceConnectionPanel: View {
    @ObservedObject var store: SurfaceStore
    @Environment(\.openSurfaceSettings) private var openSettings
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            SurfaceStateCard(symbol: symbol, title: title, detail: detail,
                             busy: store.linkPhase == .connecting || store.linkPhase == .verifying,
                             actionTitle: canRetry ? "立即重试" : (store.linkPhase == .unpaired ? "连接我的网关" : "检查连接与授权"),
                             action: { if canRetry { store.retryConnection() } else { openSettings() } })
            if let verified = store.lastVerifiedAt {
                Text("上次连接：" + verified.formatted(date: .abbreviated, time: .shortened))
                    .font(.caption).foregroundStyle(.secondary)
                Text("已保存本机配对；当前连接状态以本次验证为准。")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if let code = store.pairingCode {
                VStack(alignment: .leading, spacing: 8) {
                    Text("在网关管理页核对这组配对码").font(.subheadline).foregroundStyle(AnyviaTheme.muted)
                    Text(code).font(.largeTitle.monospaced().weight(.semibold))
                        .accessibilityIdentifier("connection-pairing-code")
                }.padding(.horizontal, 4)
            }
        }.accessibilityIdentifier("connection-panel-\(store.linkPhase.rawValue)")
    }
    private var canRetry: Bool { [.connecting, .verifying, .reconnecting, .failed].contains(store.linkPhase) }
    private var symbol: String {
        switch store.linkPhase {
        case .connecting: "network"
        case .verifying: "lock.shield"
        case .pairing: "number.square"
        case .reconnecting: "wifi.exclamationmark"
        case .revoked: "lock.slash"
        case .failed: "exclamationmark.arrow.triangle.2.circlepath"
        default: "link"
        }
    }
    private var title: String {
        switch store.linkPhase {
        case .connecting: "正在连接网关"
        case .verifying: "正在验证设备授权"
        case .pairing: "等待你确认配对"
        case .reconnecting: "暂时无法连接网关"
        case .revoked: "设备授权已失效"
        case .failed: "连接没有完成"
        default: "连接后，让事情来到手边"
        }
    }
    private var detail: String {
        switch store.linkPhase {
        case .connecting: "正在建立连接。请保持设备与网关网络可达；超时后会自动重试，也可以立即重试。"
        case .verifying: "正在核对当前设备的访问权限。验证完成后，再显示你的用量与事项。等待较久时，可以检查网关地址和网络。"
        case .pairing: "请在网关的管理页面核对配对码，选择允许这台设备查看的内容。"
        case .reconnecting: "正在尝试恢复连接。请确认设备与网关网络可达；恢复前不显示旧的私人内容。"
        case .revoked: "先前的授权已被撤销或过期。重新配对后，由你选择这台设备可以访问的内容。"
        case .failed: "请检查网关地址、网络和设备授权，再从连接设置重试。"
        default: "连接你自己的 Anyvia 网关，并明确授权这台设备。未连接时，也可以先整理本机草稿。"
        }
    }
}

struct SurfacePermissionPanel: View {
    let subject: String
    @Environment(\.openSurfaceSettings) private var openSettings
    var body: some View {
        SurfaceStateCard(symbol: "lock.shield", title: "尚未授权查看\(subject)",
                         detail: "设备已连接。请在网关管理页为这台设备授予相应范围，授权后再刷新。",
                         actionTitle: "查看连接设置", action: openSettings)
    }
}

/// Placed inside each page's safe area, above the system tab bar.
struct SurfaceActionBar: View {
    @ObservedObject var media: DisplayMedia
    var onVoice: () -> Void
    var photographic = false
    var body: some View {
        HStack(spacing: 12) {
            Button(action: onVoice) {
                Label("问 Anyvia", systemImage: "mic.fill")
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .foregroundStyle(photographic ? Color.white : AnyviaTheme.accent)
            .background((photographic ? Color.white : AnyviaTheme.accent).opacity(0.10), in: Capsule())
            .accessibilityIdentifier("voice-fab")
            if media.playing {
                Button(action: media.toggle) {
                    Image(systemName: "pause.fill").font(.title3)
                        .frame(width: 48, height: 48)
                }
                .buttonStyle(.plain)
                .background(.regularMaterial, in: Circle())
                .accessibilityLabel("暂停背景音乐")
                .accessibilityIdentifier("dock-pause-music")
            }
        }
        .frame(maxWidth: 560)
        .padding(.horizontal, 20).padding(.vertical, 10)
        .frame(maxWidth: .infinity)
        .background {
            if !photographic { AnyviaTheme.canvas.opacity(0.97) }
        }
    }
}
/// Lets the system move the voice and playback controls inline with a minimized tab bar.
@available(iOS 26.0, *)
struct SurfaceTabAccessory: View {
    @ObservedObject var media: DisplayMedia
    var onVoice: () -> Void
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onVoice) {
                Group {
                    if typeSize.isAccessibilitySize {
                        // The system accessory has a fixed height; keep its glyph legible.
                        Image(systemName: "mic.fill").font(.system(size: 22, weight: .medium))
                    } else {
                        Label("问 Anyvia", systemImage: "mic.fill").font(.body.weight(.medium))
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(AnyviaTheme.accent)
            .accessibilityLabel("问 Anyvia")
            .accessibilityIdentifier("voice-fab")
            if media.playing {
                Button(action: media.toggle) {
                    Image(systemName: "pause.fill").frame(width: 48, height: 48)
                }.buttonStyle(.plain).accessibilityLabel("暂停背景音乐")
                    .accessibilityIdentifier("dock-pause-music")
            }
        }
        .padding(.horizontal, placement == .inline ? 8 : 20)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(placement == .inline ? "tab-accessory-inline" : "tab-accessory-expanded")
    }
}

/// Observes touch-down without recognizing a gesture or cancelling native controls.
struct SurfaceInteractionObserver: UIViewRepresentable {
    var onInteraction: () -> Void
    func makeUIView(context: Context) -> ObserverView { ObserverView() }
    func updateUIView(_ view: ObserverView, context: Context) { view.probe.onInteraction = onInteraction }
    static func dismantleUIView(_ view: ObserverView, coordinator: ()) { view.detach() }
    final class ObserverView: UIView {
        let probe = TouchProbe()
        weak var observedWindow: UIWindow?
        override func didMoveToWindow() {
            super.didMoveToWindow()
            detach()
            if let window { window.addGestureRecognizer(probe); observedWindow = window }
        }
        func detach() { observedWindow?.removeGestureRecognizer(probe); observedWindow = nil }
    }
    final class TouchProbe: UIGestureRecognizer {
        var onInteraction: (() -> Void)?
        override init(target: Any?, action: Selector?) {
            super.init(target: target, action: action)
            cancelsTouchesInView = false
            delaysTouchesBegan = false
            delaysTouchesEnded = false
        }
        required init?(coder: NSCoder) { super.init(target: nil, action: nil) }
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            onInteraction?()
            state = .failed
        }
        override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
        override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }
    }
}
#endif
