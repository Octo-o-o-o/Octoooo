#if os(iOS)
import AppIntents
import AVFoundation
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import OctoCore

struct SettingsPane: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    @Binding var address: String
    @Binding var pages: SurfacePageConfig
    var onVoice: () -> Void = {}
    var onEnterStandby: () -> Void = {}
    var onEnableFocusHome: () -> Void = {}

    @State private var showPhotoPicker = false
    @State private var pendingPhotos: [HomePhotoRequest] = []
    @StateObject private var photoImport = HomePhotoImport()
    @State private var importMusic = false
    @State private var importAlbum = false
    @State private var allowLockScreenActions = AssistantSettings.allowLockScreenActions
    @State private var switchingGateway = false
    @State private var confirmDisconnect = false
    @State private var showQRScanner = false
    @State private var scannedEndpoint: String?
    @State private var scanErrorMessage: String?
    @State private var containerWidth: CGFloat = 0
    @State private var titleCollapsed = false

    @AppStorage("octoooo.push.enabled") private var pushEnabled = false
    @AppStorage("octoooo.standby.amber") private var standbyAmber = false
    @AppStorage("anyvia.reply.autoSpeak") private var autoSpeakReplies = false
    @AppStorage(AnyviaTheme.defaultsKey) private var appearance = "light"
    @AppStorage(FontStep.defaultsKey) private var fontStepRaw = 0
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var boundEndpoint: String {
        (store.binding?.endpoint ?? store.lastEndpoint).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var hasBoundGateway: Bool {
        !store.isMock && (store.connected || store.binding != nil || (!boundEndpoint.isEmpty && store.linkPhase != .unpaired))
    }

    private var twoColumns: Bool {
        let width = containerWidth > 0 ? containerWidth : (UIDevice.current.userInterfaceIdiom == .pad ? 768 : 390)
        return width >= 680 && !typeSize.isAccessibilitySize
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                AnyviaLargeTitle(title: "设置", collapsed: $titleCollapsed)

                if twoColumns {
                    HStack(alignment: .top, spacing: 16) {
                        gatewayAndPushCard
                        appearanceCard
                    }
                    HStack(alignment: .top, spacing: 16) {
                        navigationPagesCard
                        VStack(alignment: .leading, spacing: 16) {
                            standbyAndMediaCard
                            siriAndAboutCard
                        }
                    }
                } else {
                    gatewayAndPushCard
                    appearanceCard
                    navigationPagesCard
                    standbyAndMediaCard
                    siriAndAboutCard
                }

                #if DEBUG
                debugScenariosCard
                #endif
            }
            .padding(.horizontal, 24)
            .padding(.top, 16)
            .padding(.bottom, twoColumns ? 96 : 24)
            .frame(maxWidth: 1080, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background {
            GeometryReader { proxy in
                Color.clear
                    .onAppear { containerWidth = proxy.size.width }
                    .onChange(of: proxy.size.width) { _, next in containerWidth = next }
            }
        }
        .background(AnyviaTheme.canvas)
        .anyviaScrollTracking(collapsed: $titleCollapsed, reduceMotion: reduceMotion)
        .anyviaCollapsingNavigation(title: "设置", collapsed: $titleCollapsed)
        .sheet(isPresented: $showQRScanner) {
            QRScannerView { scanned in
                handleScannedQR(scanned)
            }
        }
        .alert("断开当前网关？", isPresented: $confirmDisconnect) {
            Button("断开", role: .destructive) {
                address = ""
                switchingGateway = false
                Task { await store.clearPairing() }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("断开后将清除本机配对凭据，再次连接需在网关重新批准。")
        }
        .alert(
            "连接此网关？",
            isPresented: Binding(get: { scannedEndpoint != nil }, set: { if !$0 { scannedEndpoint = nil } })
        ) {
            Button("请求配对") {
                if let target = scannedEndpoint {
                    address = target
                    switchingGateway = false
                    scannedEndpoint = nil
                    store.connect(target)
                }
            }
            Button("取消", role: .cancel) { scannedEndpoint = nil }
        } message: {
            Text("\(scannedEndpoint ?? "")\n\n请确认这是你的网关。连接后还需在电脑上核对配对码并同意。")
        }
        .alert(
            "无法识别配对码",
            isPresented: Binding(get: { scanErrorMessage != nil }, set: { if !$0 { scanErrorMessage = nil } })
        ) {
            Button("知道了", role: .cancel) { scanErrorMessage = nil }
        } message: {
            Text(scanErrorMessage ?? "")
        }
        .fullScreenCover(isPresented: $showPhotoPicker, onDismiss: {
            let requests = pendingPhotos
            pendingPhotos = []
            photoImport.start(requests, destination: media.photosRoot) { media.acceptImportedPhoto($0) }
        }) {
            NavigationStack {
                VStack(spacing: 0) {
                    Text("若照片列表一直空白，可取消后重试；iCloud 照片需要网络连接。")
                        .font(.footnote).foregroundStyle(.secondary).padding(.horizontal)
                    HomePhotoPicker { requests in
                        guard showPhotoPicker else { return }
                        pendingPhotos = requests
                        showPhotoPicker = false
                    }
                }
                .navigationTitle("选择待机照片")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") { pendingPhotos = []; showPhotoPicker = false }
                            .accessibilityIdentifier("home-photo-picker-cancel")
                    }
                }
            }
        }
        .onDisappear { photoImport.cancel() }
        .fileImporter(isPresented: $importMusic, allowedContentTypes: [.audio], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { urls.forEach(media.importTrack) }
        }
        .fileImporter(isPresented: $importAlbum, allowedContentTypes: [.folder], allowsMultipleSelection: false) { result in
            if case .success(let urls) = result, let url = urls.first { media.importAlbum(url) }
        }
    }

    private func handleScannedQR(_ raw: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        do {
            scannedEndpoint = try PairingQr.endpoint(trimmed)
        } catch {
            scanErrorMessage = "这不是可用的 HTTPS 网关地址，请扫描网关显示的配对码。"
        }
    }

    // MARK: - Cards

    private var gatewayAndPushCard: some View {
        settingsCard(title: "网关与提醒") {
            if hasBoundGateway && !switchingGateway {
                let endpointLabel = boundEndpoint.ifEmpty("当前网关")
                let gatewayTitle: String = {
                    if store.connected { return "已连接至 \(endpointLabel)" }
                    if store.linkPhase == .reconnecting { return "正在重连 \(endpointLabel)" }
                    if store.linkPhase == .verifying { return "正在验证 \(endpointLabel)" }
                    return "已绑定 \(endpointLabel)"
                }()
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .center, spacing: 10) {
                        Circle()
                            .fill(store.connected ? AnyviaTheme.success : AnyviaTheme.accent)
                            .frame(width: 8, height: 8)
                        Text(gatewayTitle)
                            .font(.body.weight(.medium))
                            .foregroundStyle(AnyviaTheme.ink)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .accessibilityIdentifier("gateway-connected-label")
                        Spacer(minLength: 4)
                        HStack(spacing: 8) {
                            Button("扫码/切换") {
                                if address.isEmpty { address = boundEndpoint }
                                switchingGateway = true
                            }
                            .font(.subheadline.weight(.medium))
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .accessibilityIdentifier("settings-switch-gateway")

                            Button("断开", role: .destructive) {
                                confirmDisconnect = true
                            }
                            .font(.subheadline.weight(.medium))
                            .buttonStyle(.borderless)
                            .controlSize(.small)
                            .accessibilityIdentifier("settings-disconnect")
                        }
                    }
                    Text(store.status)
                        .font(.caption)
                        .foregroundStyle(AnyviaTheme.muted)
                        .lineLimit(1)
                        .accessibilityIdentifier("connection-status")
                }
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(store.isMock ? "演示模式" : (switchingGateway ? "切换网关" : "未连接网关"))
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(AnyviaTheme.muted)
                        Spacer()
                        if switchingGateway && hasBoundGateway {
                            Button("收起") { switchingGateway = false }
                                .font(.subheadline)
                                .buttonStyle(.borderless)
                        }
                    }

                    Button {
                        showQRScanner = true
                    } label: {
                        Label("扫描二维码连接", systemImage: "qrcode.viewfinder")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .accessibilityIdentifier("scan-pairing")

                    HStack(spacing: 10) {
                        TextField("https://网关地址", text: $address)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .accessibilityIdentifier("gateway-address")

                        Button("请求配对") {
                            switchingGateway = false
                            store.connect(address)
                        }
                        .buttonStyle(.bordered)
                        .disabled(address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        .accessibilityIdentifier("pair-device")
                    }

                    if let code = store.pairingCode {
                        Text(code)
                            .font(.title.monospaced().weight(.semibold))
                            .foregroundStyle(AnyviaTheme.ink)
                            .accessibilityIdentifier("pairing-code")
                    }

                    HStack(spacing: 12) {
                        Text(store.status)
                            .font(.caption)
                            .foregroundStyle(AnyviaTheme.muted)
                            .lineLimit(2)
                            .accessibilityIdentifier("connection-status")
                        Spacer(minLength: 0)
                        if !hasBoundGateway && CredentialVault.load() != nil {
                            Button("恢复配对") { store.restore() }
                                .font(.caption.weight(.medium))
                                .buttonStyle(.borderless)
                        }
                    }
                }
            }

            Divider().opacity(0.55)

            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("系统提醒")
                        .font(.body)
                        .foregroundStyle(AnyviaTheme.ink)
                    Text(store.pushStatus)
                        .font(.caption)
                        .foregroundStyle(AnyviaTheme.muted)
                        .lineLimit(1)
                        .accessibilityIdentifier("push-status")
                }
                Spacer(minLength: 8)
                Toggle("系统提醒", isOn: Binding(
                    get: { pushEnabled },
                    set: { wantEnable in
                        if wantEnable {
                            store.requestNotifications?()
                        } else {
                            pushEnabled = false
                            Task { await store.disablePush(); store.stopNotifications?() }
                        }
                    }
                ))
                .labelsHidden()
                .disabled(store.isMock || (!store.connected && !pushEnabled))
                .accessibilityIdentifier("push-switch")
            }
        }
    }

    private var appearanceCard: some View {
        settingsCard(title: "外观与语音") {
            VStack(alignment: .leading, spacing: 8) {
                Text("主题")
                    .font(.subheadline)
                    .foregroundStyle(AnyviaTheme.muted)
                Picker("主题", selection: $appearance) {
                    Text("Light · 浅色").tag("light")
                    Text("Dark · 深色").tag("dark")
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("theme-picker")
            }

            Divider().opacity(0.55)

            VStack(alignment: .leading, spacing: 8) {
                Text("字体大小")
                    .font(.subheadline)
                    .foregroundStyle(AnyviaTheme.muted)
                Picker("档位", selection: $fontStepRaw) {
                    ForEach(FontStep.allCases, id: \.rawValue) { step in
                        Text(step.label).tag(step.rawValue)
                    }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("settings-fontstep")
            }

            Divider().opacity(0.55)

            Toggle("默认语音回复", isOn: $autoSpeakReplies)
                .accessibilityIdentifier("settings-auto-speak")

            Divider().opacity(0.55)

            HStack {
                Text("专注首页")
                    .font(.body)
                    .foregroundStyle(AnyviaTheme.ink)
                Spacer()
                Button("打开", action: onEnableFocusHome)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .accessibilityIdentifier("enable-focus-home")
            }
        }
    }

    private var navigationPagesCard: some View {
        let ordered = pages.effectiveOrder
        return settingsCard(title: "导航栏") {
            VStack(spacing: 4) {
                ForEach(Array(ordered.enumerated()), id: \.element) { index, item in
                    if index > 0 {
                        Divider().opacity(0.45)
                    }
                    pageRow(index: index, last: ordered.count - 1, tab: item)
                }
            }
        }
    }

    private var standbyAndMediaCard: some View {
        settingsCard(title: "待机与背景") {
            HStack {
                Text("待机画面")
                    .font(.body)
                    .foregroundStyle(AnyviaTheme.ink)
                Spacer()
                Button("进入待机", action: onEnterStandby)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .accessibilityIdentifier("settings-enter-standby")
            }

            Divider().opacity(0.55)

            Toggle("待机照片", isOn: Binding(get: { media.photosOn && !media.photos.isEmpty }, set: { _ in media.togglePhotos() }))
                .disabled(media.photos.isEmpty)
                .accessibilityIdentifier("settings-photos")

            HStack(spacing: 10) {
                Button { showPhotoPicker = true } label: {
                    Label("从照片图库导入", systemImage: "photo.on.rectangle")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(photoImport.running)
                .accessibilityIdentifier("settings-import-photos")

                Text(media.photos.isEmpty ? "未导入照片" : "已导入 \(media.photos.count) 张")
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)

                Spacer(minLength: 0)

                if !media.photos.isEmpty {
                    Button("清空", role: .destructive, action: media.clearPhotos)
                        .font(.caption)
                        .buttonStyle(.borderless)
                        .disabled(photoImport.running)
                }
            }

            if photoImport.running {
                HStack(spacing: 10) {
                    if let progress = photoImport.progress {
                        ProgressView(progress)
                    } else {
                        ProgressView()
                    }
                    Button("取消导入") { photoImport.cancel() }
                        .font(.caption)
                        .buttonStyle(.borderless)
                }
            }
            if !photoImport.message.isEmpty {
                Text(photoImport.message)
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)
                    .accessibilityIdentifier("photo-import-status")
            }

            Toggle("极简画框模式", isOn: Binding(get: { media.lockMinimal }, set: { _ in media.toggleMinimal() }))
                .accessibilityIdentifier("settings-lock-minimal")
            Toggle("床头红珀护眼相", isOn: $standbyAmber)
                .accessibilityIdentifier("settings-standby-amber")
            Toggle("唤醒提示音", isOn: Binding(get: { media.wakeChime }, set: { _ in media.toggleWake() }))
                .accessibilityIdentifier("settings-wake")
            Toggle("隐藏待机电量", isOn: Binding(get: { media.hideBattery }, set: { _ in media.toggleBatteryHidden() }))
                .accessibilityIdentifier("settings-battery")

            Divider().opacity(0.55)

            VStack(alignment: .leading, spacing: 10) {
                Text("背景音乐")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(AnyviaTheme.muted)
                if !media.available {
                    Text("从文件导入音频或专辑文件夹。")
                        .font(.caption)
                        .foregroundStyle(AnyviaTheme.muted)
                        .accessibilityIdentifier("music-empty")
                }
                HStack(spacing: 8) {
                    Button("<") { media.prevFolder() }.buttonStyle(.bordered).controlSize(.small).accessibilityIdentifier("music-prev")
                    Text(media.filterAll ? "全部" : media.folder.ifEmpty("—"))
                        .font(.subheadline)
                        .lineLimit(1)
                        .accessibilityIdentifier("music-folder")
                    Button(">") { media.nextFolder() }.buttonStyle(.bordered).controlSize(.small).accessibilityIdentifier("music-next")
                    Text(DisplayAmbient.trackTitle(media.track).ifEmpty(media.status))
                        .font(.caption)
                        .foregroundStyle(AnyviaTheme.muted)
                        .lineLimit(1)
                        .accessibilityIdentifier("music-track")
                    Spacer(minLength: 0)
                }
                HStack(spacing: 8) {
                    Button(media.shuffle ? "随机" : "顺序") { media.toggleShuffle() }
                        .buttonStyle(.bordered).controlSize(.small).accessibilityIdentifier("music-order")
                    Button(media.playing ? "暂停" : "播放") { media.toggle() }
                        .buttonStyle(.bordered).controlSize(.small).accessibilityIdentifier("music-play")
                    Spacer()
                    Button("-") { media.volumeDown() }.buttonStyle(.bordered).controlSize(.small).accessibilityIdentifier("music-down")
                    Text("\(media.volume)").font(.subheadline.monospacedDigit()).accessibilityIdentifier("music-volume")
                    Button("+") { media.volumeUp() }.buttonStyle(.bordered).controlSize(.small).accessibilityIdentifier("music-up")
                }
                HStack(spacing: 12) {
                    Button("导入音频文件") { importMusic = true }.font(.subheadline).buttonStyle(.borderless)
                    Button("导入专辑文件夹") { importAlbum = true }.font(.subheadline).buttonStyle(.borderless)
                }
            }
        }
    }

    private var siriAndAboutCard: some View {
        settingsCard(title: "Siri 与快捷指令") {
            SiriTipView(intent: BriefingIntent())
            ShortcutsLink()
            Toggle("允许锁屏执行已读和忽略", isOn: $allowLockScreenActions)
                .onChange(of: allowLockScreenActions) { _, value in
                    AssistantSettings.setAllowLockScreenActions(value)
                }
                .accessibilityIdentifier("siri-lock-screen-actions")

            Divider().opacity(0.55)

            HStack {
                Text(UIDevice.current.userInterfaceIdiom == .pad ? "Anyvia · iPad" : "Anyvia · iPhone")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(AnyviaTheme.ink)
                Spacer()
                Text(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(AnyviaTheme.muted)
            }
        }
    }

    #if DEBUG
    private var debugScenariosCard: some View {
        let scenarios: [(String, String)] = [
            ("calm", "平静用量"),
            ("running", "任务运行"),
            ("attention", "需要查看"),
            ("stale", "过期采样"),
            ("unknown", "未知用量"),
            ("empty", "空白数据"),
            ("long-content", "长内容"),
        ]
        let columns = Array(repeating: GridItem(.flexible(minimum: 80), spacing: 8), count: twoColumns ? 4 : 2)
        return settingsCard(title: "合成演示（DEBUG）") {
            LazyVGrid(columns: columns, alignment: .leading, spacing: 8) {
                ForEach(scenarios, id: \.0) { state in
                    Button(state.1) { store.mock(state: state.0) }
                        .font(.subheadline)
                        .frame(maxWidth: .infinity, alignment: .center)
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .accessibilityIdentifier("mock-\(state.0)")
                }
            }
        }
    }
    #endif

    private func settingsCard<Content: View>(title: String? = nil, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            if let title {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(AnyviaTheme.muted)
            }
            content()
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    private func pageRow(index: Int, last: Int, tab: SurfaceTab) -> some View {
        HStack(spacing: 10) {
            Image(systemName: tab.symbol)
                .font(.subheadline)
                .foregroundStyle(AnyviaTheme.muted)
                .frame(width: 22)
            Text(tab.title)
                .font(.body)
                .foregroundStyle(AnyviaTheme.ink)
                .lineLimit(1)
            Spacer(minLength: 8)
            Button {
                $pages.wrappedValue.move(tab, by: -1)
            } label: {
                Image(systemName: "chevron.up")
                    .font(.subheadline.weight(.semibold))
                    .frame(width: 36, height: 36)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(index == 0 ? AnyviaTheme.muted.opacity(0.35) : AnyviaTheme.ink)
            .disabled(index == 0)
            .accessibilityLabel("上移\(tab.title)")
            .accessibilityIdentifier("page-up-\(tab.rawValue)")

            Button {
                $pages.wrappedValue.move(tab, by: 1)
            } label: {
                Image(systemName: "chevron.down")
                    .font(.subheadline.weight(.semibold))
                    .frame(width: 36, height: 36)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(index == last ? AnyviaTheme.muted.opacity(0.35) : AnyviaTheme.ink)
            .disabled(index == last)
            .accessibilityLabel("下移\(tab.title)")
            .accessibilityIdentifier("page-down-\(tab.rawValue)")

            if tab.canHide {
                Toggle("显示", isOn: Binding(
                    get: { !pages.isHidden(tab) },
                    set: { $pages.wrappedValue.setHidden(tab, !$0) }
                ))
                .labelsHidden()
                .accessibilityIdentifier("page-toggle-\(tab.rawValue)")
            } else {
                Text("常驻")
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)
                    .frame(minWidth: 44, alignment: .trailing)
            }
        }
        .padding(.vertical, 4)
    }
}

// MARK: - QR Code Scanner Sheet (`AVCaptureSession` with Simulator / No-Camera Fallback)

struct QRScannerView: View {
    var onScan: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var authorization: AVAuthorizationStatus = AVCaptureDevice.authorizationStatus(for: .video)
    @State private var manualEndpoint = ""
    @State private var delivered = false
    @State private var cameraFailed = false

    private var hasCameraHardware: Bool {
        #if targetEnvironment(simulator)
        return false
        #else
        return AVCaptureDevice.default(for: .video) != nil
        #endif
    }

    var body: some View {
        NavigationStack {
            Group {
                if hasCameraHardware && !cameraFailed && authorization == .authorized {
                    ZStack(alignment: .bottom) {
                        QRCameraCaptureView(
                            onCode: { raw in
                                guard !delivered else { return }
                                delivered = true
                                dismiss()
                                onScan(raw)
                            },
                            onUnavailable: {
                                cameraFailed = true
                            }
                        )
                        .ignoresSafeArea()

                        VStack(spacing: 8) {
                            Image(systemName: "qrcode.viewfinder")
                                .font(.title2)
                            Text("将网关显示的配对二维码置于取景框内")
                                .font(.subheadline.weight(.medium))
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 20)
                        .padding(.vertical, 14)
                        .background(.black.opacity(0.62), in: Capsule())
                        .padding(.bottom, 32)
                    }
                } else {
                    fallbackPane
                }
            }
            .background(AnyviaTheme.canvas)
            .navigationTitle("扫描配对二维码")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                        .accessibilityIdentifier("qr-scanner-cancel")
                }
            }
            .task {
                guard hasCameraHardware else { return }
                if authorization == .notDetermined {
                    let granted = await AVCaptureDevice.requestAccess(for: .video)
                    authorization = granted ? .authorized : .denied
                }
            }
        }
    }

    private var fallbackPane: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 8) {
                    Image(systemName: "qrcode.viewfinder")
                        .font(.system(size: 36, weight: .medium))
                        .foregroundStyle(AnyviaTheme.accent)
                    Text(!hasCameraHardware || cameraFailed ? "此设备没有可用摄像头" : "未开启相机权限")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(AnyviaTheme.ink)
                    Text(!hasCameraHardware || cameraFailed
                         ? "模拟器或无摄像头环境下，可直接粘贴网关显示的 HTTPS 地址完成配对。"
                         : "请在系统设置中允许相机权限以扫描二维码，或在下方直接输入 HTTPS 网关地址。")
                        .font(.subheadline)
                        .foregroundStyle(AnyviaTheme.muted)
                }

                if hasCameraHardware && (authorization == .denied || authorization == .restricted),
                   let settingsURL = URL(string: UIApplication.openSettingsURLString) {
                    Link("打开系统设置", destination: settingsURL)
                        .font(.subheadline.weight(.semibold))
                }

                TextField("https://网关地址", text: $manualEndpoint)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .padding(14)
                    .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .accessibilityIdentifier("qr-fallback-endpoint")

                Button("使用此地址") {
                    let value = manualEndpoint.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !value.isEmpty, !delivered else { return }
                    delivered = true
                    dismiss()
                    onScan(value)
                }
                .buttonStyle(.borderedProminent)
                .foregroundStyle(AnyviaTheme.onAccent)
                .disabled(manualEndpoint.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityIdentifier("qr-fallback-submit")
            }
            .padding(24)
            .frame(maxWidth: 520, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
    }
}

private struct QRCameraCaptureView: UIViewControllerRepresentable {
    let onCode: (String) -> Void
    let onUnavailable: () -> Void

    func makeUIViewController(context: Context) -> QRCameraViewController {
        let controller = QRCameraViewController()
        controller.onCode = onCode
        controller.onUnavailable = onUnavailable
        return controller
    }

    func updateUIViewController(_ uiViewController: QRCameraViewController, context: Context) {
        uiViewController.onCode = onCode
        uiViewController.onUnavailable = onUnavailable
    }
}

private final class CaptureSessionRunner: @unchecked Sendable {
    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "org.octoooo.r6.qr-capture")

    func start() {
        queue.async { [session] in
            if !session.isRunning { session.startRunning() }
        }
    }

    func stop() {
        queue.async { [session] in
            if session.isRunning { session.stopRunning() }
        }
    }
}

private final class QRMetadataRelay: NSObject, AVCaptureMetadataOutputObjectsDelegate, @unchecked Sendable {
    var onDetected: (@Sendable (String) -> Void)?

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard let object = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              object.type == .qr,
              let value = object.stringValue, !value.isEmpty else { return }
        onDetected?(value)
    }
}

@MainActor
private final class QRCameraViewController: UIViewController {
    var onCode: ((String) -> Void)?
    var onUnavailable: (() -> Void)?

    private let runner = CaptureSessionRunner()
    private let relay = QRMetadataRelay()
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var configured = false
    private var finished = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        relay.onDetected = { [weak self] code in
            Task { @MainActor in
                guard let self, !self.finished else { return }
                self.finished = true
                self.runner.stop()
                self.onCode?(code)
            }
        }
        configureSession()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        if configured && !finished { runner.start() }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        runner.stop()
    }

    private func configureSession() {
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              runner.session.canAddInput(input) else {
            onUnavailable?()
            return
        }
        runner.session.addInput(input)

        let metadata = AVCaptureMetadataOutput()
        guard runner.session.canAddOutput(metadata) else {
            onUnavailable?()
            return
        }
        runner.session.addOutput(metadata)
        metadata.setMetadataObjectsDelegate(relay, queue: .main)
        if metadata.availableMetadataObjectTypes.contains(.qr) {
            metadata.metadataObjectTypes = [.qr]
        } else {
            onUnavailable?()
            return
        }

        let layer = AVCaptureVideoPreviewLayer(session: runner.session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.addSublayer(layer)
        previewLayer = layer
        configured = true
    }
}

struct PairingFeedbackView: View {
    @ObservedObject var store: SurfaceStore
    var onDone: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if store.pairingCompleted {
                    Image(systemName: "checkmark.circle")
                        .font(.largeTitle)
                        .foregroundStyle(AnyviaTheme.accent)
                    Text("配对成功")
                        .font(.largeTitle.bold())
                    Text("这台设备已连接到你的网关。你可以在网关中管理设备的访问范围。")
                        .foregroundStyle(AnyviaTheme.muted)
                    Button("完成", action: onDone)
                        .buttonStyle(.borderedProminent)
                        .foregroundStyle(AnyviaTheme.onAccent)
                        .accessibilityIdentifier("pairing-done")
                } else {
                    Button("关闭") { store.cancelPairing() }
                        .accessibilityIdentifier("pairing-close")
                    Text(store.pairingCode == nil ? "正在连接网关" : "等待网关同意")
                        .font(.largeTitle.bold())
                    if let code = store.pairingCode {
                        Text("请在电脑上核对相同的配对码，然后同意这台设备。")
                        Text(code)
                            .font(.largeTitle.monospaced())
                            .accessibilityIdentifier("pairing-code")
                    } else {
                        ProgressView()
                    }
                    Text(store.status).foregroundStyle(AnyviaTheme.muted)
                    Button("取消配对") { store.cancelPairing() }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("pairing-cancel")
                }
            }
            .frame(maxWidth: 600, alignment: .leading)
            .padding(24)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(AnyviaTheme.canvas)
        .accessibilityIdentifier(store.pairingCompleted ? "pairing-success" : "pairing-waiting")
    }
}

private extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}
#endif
