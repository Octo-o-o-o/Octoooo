#if os(iOS)
import AppIntents
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import OctoCore

struct SettingsPane: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    @Binding var address: String
    @Binding var pages: SurfacePageConfig
    var onVoice: () -> Void
    @State private var showPhotoPicker = false
    @State private var pendingPhotos: [HomePhotoRequest] = []
    @StateObject private var photoImport = HomePhotoImport()
    @State private var importMusic = false
    @State private var importAlbum = false
    @State private var allowLockScreenActions = AssistantSettings.allowLockScreenActions
    @AppStorage("anyvia.reply.autoSpeak") private var autoSpeakReplies = false
    @AppStorage(AnyviaTheme.defaultsKey) private var appearance = "light"
    @AppStorage(FontStep.defaultsKey) private var fontStepRaw = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var titleCollapsed = false

    var body: some View {
        Form {
            Section {
                AnyviaLargeTitle(title: "设置", collapsed: $titleCollapsed)
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
            .listRowBackground(Color.clear)
            Section("外观") {
                Picker("主题", selection: $appearance) {
                    Text("Light · 浅色").tag("light")
                    Text("Dark · 深色").tag("dark")
                }.pickerStyle(.segmented).accessibilityIdentifier("theme-picker")
                Text("沿用 Anyvia 官网配色，切换后自动保存。").font(.footnote).foregroundStyle(AnyviaTheme.muted)
            }.listRowBackground(AnyviaTheme.card)

            Section("设备配对") {
                Text("连接自己的网关，在管理页核对配对码，并选择这台设备可以查看的内容。每台设备独立授权。").font(.footnote)
                TextField("https://网关地址", text: $address)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .accessibilityIdentifier("gateway-address")
                Button("请求配对") { store.connect(address) }.accessibilityIdentifier("pair-device")
                if let code = store.pairingCode {
                    Text(code).font(.largeTitle.monospaced()).accessibilityIdentifier("pairing-code")
                }
                Button("恢复本机配对") { store.restore() }
                Button("清除本机配对", role: .destructive) { Task { await store.clearPairing() } }
                ConnectionStatus(store: store)
            }
            Section("语音与形象") {
                Toggle("默认语音回复", isOn: $autoSpeakReplies)
                    .accessibilityIdentifier("settings-auto-speak")
                Text("开启后，应用内新收到的回复会用系统声音朗读；关闭时可点播放图标手动朗读。Siri 和快捷指令不会重复播报。形象设置由网关管理。")
                    .font(.footnote)
            }
            Section("字体大小") {
                Picker("档位", selection: $fontStepRaw) {
                    ForEach(FontStep.allCases, id: \.rawValue) { step in
                        Text(step.label).tag(step.rawValue)
                    }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("settings-fontstep")
                Text("0 为默认；-1 更紧凑能看到更多内容，+1~+3 逐级放大适合远距离观看。")
                    .font(.footnote)
                    .foregroundStyle(AnyviaTheme.muted)
            }
            Section("页面") {
                ForEach(Array(pages.effectiveOrder.enumerated()), id: \.element) { index, tab in
                    pageRow(index: index, last: pages.effectiveOrder.count - 1, tab: tab)
                }
                Text("勾选展示；上下箭头调整顺序，滑动与底栏按此顺序切换。新页面自动列入。")
                    .font(.footnote)
                    .foregroundStyle(AnyviaTheme.muted)
            }
            Section("首页") {
                Button("休眠时间 · \(DisplayAmbient.idleLabel(media.idleSec))") { media.cycleIdle() }
                    .accessibilityIdentifier("settings-idle")
                Toggle("首页照片", isOn: Binding(get: { media.photosOn && !media.photos.isEmpty }, set: { _ in media.togglePhotos() }))
                    .disabled(media.photos.isEmpty)
                    .accessibilityIdentifier("settings-photos")
                Text(media.photos.isEmpty ? "还没有导入照片" : "已导入 \(media.photos.count) 张")
                    .font(.footnote)
                    .foregroundStyle(AnyviaTheme.muted)
                Button { showPhotoPicker = true } label: {
                    Label("从照片图库导入", systemImage: "photo.on.rectangle")
                }
                .disabled(photoImport.running)
                .accessibilityIdentifier("settings-import-photos")
                if photoImport.running {
                    if let progress = photoImport.progress {
                        ProgressView(progress)
                    } else {
                        ProgressView()
                    }
                    Button("取消导入") { photoImport.cancel() }
                }
                if !photoImport.message.isEmpty {
                    Text(photoImport.message).font(.footnote)
                        .accessibilityIdentifier("photo-import-status")
                }
                if !media.photos.isEmpty {
                    Button("清空首页照片", role: .destructive, action: media.clearPhotos)
                        .disabled(photoImport.running)
                }
                Toggle("唤醒提示音", isOn: Binding(get: { media.wakeChime }, set: { _ in media.toggleWake() }))
                    .accessibilityIdentifier("settings-wake")
                Toggle("隐藏电量显示", isOn: Binding(get: { media.hideBattery }, set: { _ in media.toggleBatteryHidden() }))
                    .accessibilityIdentifier("settings-battery")
            }
            Section("背景音乐") {
                if !media.available {
                    Text("从文件导入，或用 Finder 把专辑放到本 App 的文件 octoooo/music。")
                        .font(.footnote)
                        .foregroundStyle(AnyviaTheme.muted)
                        .accessibilityIdentifier("music-empty")
                }
                HStack {
                    Button("<") { media.prevFolder() }.accessibilityIdentifier("music-prev")
                    Text(media.filterAll ? "全部" : media.folder.ifEmpty("—"))
                        .lineLimit(1)
                        .accessibilityIdentifier("music-folder")
                    Button(">") { media.nextFolder() }.accessibilityIdentifier("music-next")
                    Text(DisplayAmbient.trackTitle(media.track).ifEmpty(media.status))
                        .foregroundStyle(AnyviaTheme.muted)
                        .lineLimit(1)
                        .accessibilityIdentifier("music-track")
                }
                HStack {
                    Button(media.shuffle ? "随机" : "顺序") { media.toggleShuffle() }.accessibilityIdentifier("music-order")
                    Button(media.playing ? "暂停" : "播放") { media.toggle() }.accessibilityIdentifier("music-play")
                    Spacer()
                    Button("-") { media.volumeDown() }.accessibilityIdentifier("music-down")
                    Text("\(media.volume)").accessibilityIdentifier("music-volume")
                    Button("+") { media.volumeUp() }.accessibilityIdentifier("music-up")
                }
                Button("导入音频文件") { importMusic = true }
                Button("导入专辑文件夹") { importAlbum = true }
            }
            Section("Siri 与快捷指令") {
                Text("App 快捷指令不会出现在「所有快捷指令」的色块里。请点下面的链接，或在快捷指令搜索框输入 Anyvia。对 Siri 说「问阿尼娅」或「阿尼娅用量」。").font(.footnote)
                SiriTipView(intent: BriefingIntent())
                ShortcutsLink()
                Toggle("允许锁屏执行已读和忽略", isOn: $allowLockScreenActions)
                    .onChange(of: allowLockScreenActions) { _, value in AssistantSettings.setAllowLockScreenActions(value) }
                    .accessibilityIdentifier("siri-lock-screen-actions")
                Text("默认查询可在锁屏完成；已读和忽略需要解锁。HomePod 个人请求会转发到本机，开启上一项后才能口头确认。").font(.footnote)
                Link("添加定时播报模板", destination: URL(string: "shortcuts://create-shortcut")!)
                Link("添加到快捷指令：听写后提问", destination: URL(string: "shortcuts://create-shortcut")!)
            }
            Section("后台提醒") {
                Text(store.pushStatus).font(.footnote).accessibilityIdentifier("push-status")
                Button("启用系统提醒") { store.requestNotifications?() }.disabled(store.isMock || !store.connected).accessibilityIdentifier("enable-push")
                Button("停用系统提醒") { Task { await store.disablePush(); store.stopNotifications?() } }.accessibilityIdentifier("disable-push")
                Text("提醒仅显示有更新。打开后重新读取授权内容，不自动标为已读。手表沿用手机镜像。").font(.footnote)
            }
            Section("合成演示") {
                Text("不读取真实来源，不触发系统通知。").font(.footnote)
                ForEach([("calm", "平静用量"), ("running", "任务运行"), ("attention", "需要查看"), ("stale", "过期采样"), ("unknown", "未知用量")], id: \.0) { state in
                    Button(state.1) { store.mock(state: state.0) }.accessibilityIdentifier("mock-\(state.0)")
                }
            }
            if store.readonly {
                Section { Text("此表使用独立设备身份。请在主人端绑定父设备并授予只读范围；翻页不改变读态。") }
            }
            Section("关于") {
                Text(UIDevice.current.userInterfaceIdiom == .pad ? "Anyvia · iPad" : "Anyvia · iPhone")
                Text("用量、任务与语音共用同一套设备授权，不复制其他设备的 grant。")
                    .font(.footnote)
                    .foregroundStyle(AnyviaTheme.muted)
            }
        }
        .scrollContentBackground(.hidden)
        .frame(maxWidth: 920)
        .frame(maxWidth: .infinity)
        .background(AnyviaTheme.canvas)
        .anyviaScrollTracking(collapsed: $titleCollapsed, reduceMotion: reduceMotion)
        .anyviaCollapsingNavigation(title: "设置", collapsed: $titleCollapsed)
        .buttonStyle(.borderless)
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
                .navigationTitle("选择首页照片")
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
}

private extension SettingsPane {
    func pageRow(index: Int, last: Int, tab: SurfaceTab) -> some View {
        HStack(spacing: 6) {
            Text("\(index + 1)").font(.subheadline).foregroundStyle(AnyviaTheme.muted).frame(width: 22)
            Text(tab.title)
            Spacer()
            Button(action: { $pages.wrappedValue.move(tab, by: -1) }) {
                Image(systemName: "chevron.up").frame(width: 44, height: 44)
            }
            .disabled(index == 0)
            .accessibilityIdentifier("page-up-\(tab.rawValue)")
            Button(action: { $pages.wrappedValue.move(tab, by: 1) }) {
                Image(systemName: "chevron.down").frame(width: 44, height: 44)
            }
            .disabled(index == last)
            .accessibilityIdentifier("page-down-\(tab.rawValue)")
            if tab.canHide {
                Toggle("显示", isOn: Binding(get: { !pages.isHidden(tab) },
                                           set: { $pages.wrappedValue.setHidden(tab, !$0) }))
                    .labelsHidden()
                    .accessibilityIdentifier("page-toggle-\(tab.rawValue)")
            } else {
                Text("常驻").font(.footnote).foregroundStyle(AnyviaTheme.muted)
            }
        }
    }
}

struct PairingFeedbackView: View {
    @ObservedObject var store: SurfaceStore
    var onDone: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if store.pairingCompleted {
                    Image(systemName: "checkmark.circle").font(.largeTitle).foregroundStyle(AnyviaTheme.accent)
                    Text("配对成功").font(.largeTitle.bold())
                    Text("这台设备已连接到你的网关。你可以在网关中管理设备的访问范围。")
                        .foregroundStyle(AnyviaTheme.muted)
                    Button("完成", action: onDone).buttonStyle(.borderedProminent).accessibilityIdentifier("pairing-done")
                } else {
                    Button("关闭") { store.cancelPairing() }.accessibilityIdentifier("pairing-close")
                    Text(store.pairingCode == nil ? "正在连接网关" : "等待网关同意").font(.largeTitle.bold())
                    if let code = store.pairingCode {
                        Text("请在电脑上核对相同的配对码，然后同意这台设备。")
                        Text(code).font(.largeTitle.monospaced()).accessibilityIdentifier("pairing-code")
                    } else { ProgressView() }
                    Text(store.status).foregroundStyle(AnyviaTheme.muted)
                    Button("取消配对") { store.cancelPairing() }.buttonStyle(.bordered).accessibilityIdentifier("pairing-cancel")
                }
            }.frame(maxWidth: 600, alignment: .leading).padding(24)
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
