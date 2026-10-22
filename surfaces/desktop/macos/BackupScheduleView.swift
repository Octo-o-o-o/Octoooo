import SwiftUI

struct BackupScheduleView: View {
    @ObservedObject var host: GatewayHost
    @Environment(\.dismiss) private var dismiss
    @State private var revision = ""
    @State private var enabled = false
    @State private var hours = 24
    @State private var keep = 14
    @State private var directory = ""
    @State private var phrase = ""
    @State private var confirmation = ""
    @State private var status = ""
    @State private var busy = false
    @State private var error = ""
    @MainActor private func reload() async throws {
        let data = try await host.localConfiguration("backup-schedule", ["action": "read"])
        guard let result = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        revision = result["revision"] as? String ?? ""; enabled = result["enabled"] as? Bool ?? false
        hours = result["intervalHours"] as? Int ?? 24; keep = result["keep"] as? Int ?? 14; directory = result["directory"] as? String ?? ""
        func date(_ key: String) -> String { guard let ms = result[key] as? Double, ms > 0 else { return "尚无" }; return Date(timeIntervalSince1970: ms / 1000).formatted() }
        status = "凭据服务：\(result["provider"] ?? "未知") · 已托管：\(result["credentialConfigured"] ?? false)\n状态：\(result["state"] ?? "") · 保留：\(result["retained"] ?? 0)\n最近成功：\(date("lastSuccess")) · 下次：\(date("nextRun"))"
    }
    private func action(_ name: String) {
        Task { busy = true; defer { busy = false }; do {
            var input: [String: Any] = ["action": name, "expectedRevision": revision]
            if name == "save" { input.merge(["enabled": enabled, "intervalHours": hours, "keep": keep, "directory": directory, "phrase": phrase, "confirmation": confirmation]) { _, new in new } }
            _ = try await host.localConfiguration("backup-schedule", input); phrase = ""; confirmation = ""; try await reload(); error = ""
        } catch { self.error = error.localizedDescription } }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("自动备份与口令托管").font(.title2)
            Text("网关运行且登录钥匙串可用时自动备份。离线后重新运行会补做一次；锁定时失败并稍后重试。口令不随备份迁移，请另存文件口令和原资料库口令。").font(.caption).fixedSize(horizontal: false, vertical: true)
            Toggle("启用无人值守备份", isOn: $enabled)
            Stepper("间隔：\(hours) 小时", value: $hours, in: 1...720)
            Stepper("保留：\(keep) 个备份", value: $keep, in: 1...365)
            TextField("本机目标目录", text: $directory)
            Button("选择目录…") { let panel = NSOpenPanel(); panel.canChooseFiles = false; panel.canChooseDirectories = true; if panel.runModal() == .OK { directory = panel.url?.standardizedFileURL.path ?? directory } }
            SecureField("新文件口令（至少 12 字符；留空保留现有）", text: $phrase)
            SecureField("再次输入新口令", text: $confirmation)
            Text(status).font(.caption).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            HStack { Button("保存") { action("save") }; Button("立即备份并验证") { action("run") }; Button("移除已停用的托管口令") { action("forget") } }
            Button("关闭") { phrase = ""; confirmation = ""; dismiss() }
        }.padding(24).frame(width: 640).disabled(busy).interactiveDismissDisabled(busy)
        .task { do { _ = try await host.tool("init"); try await reload() } catch { self.error = error.localizedDescription } }
    }
}
