import SwiftUI

private struct NodeSetting: Decodable, Identifiable {
    let key: String; let label: String; let group: String; let type: String; let value: String?; let configured: Bool
    var id: String { key }
}
private struct NodeSettingsSnapshot: Decodable { let revision: String; let settings: [NodeSetting] }

struct NodeSettingsView: View {
    @ObservedObject var host: GatewayHost
    @Environment(\.dismiss) private var dismiss
    @State private var snapshot: NodeSettingsSnapshot?
    @State private var values: [String: String] = [:]
    @State private var changed: Set<String> = []
    @State private var reset: Set<String> = []
    @State private var busy = false
    @State private var error = ""
    @State private var preview = ""
    @State private var confirm = false
    private func bodyInput() -> [String: Any] {
        var updates: [String: Any] = [:]
        for key in changed { updates[key] = reset.contains(key) ? NSNull() : (values[key] ?? "") as Any }
        return ["expectedRevision": snapshot?.revision ?? "", "updates": updates]
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("节点参数").font(.title2)
            Text("配置保存在这台 Mac。应用前核验并预览，随后重启本 App 拥有的节点。密钥不回显。Agent 登录、工具批准及设备配对仍由完整面板的原页面管理。").font(.caption)
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            ScrollView { VStack(alignment: .leading, spacing: 12) {
                ForEach(snapshot?.settings ?? []) { field in
                    VStack(alignment: .leading) {
                        Text("\(field.group) · \(field.label)")
                        Text(field.key + (field.configured ? " · 节点配置" : " · 默认值")).font(.caption).foregroundStyle(.secondary)
                        let binding = Binding<String>(get: { values[field.key] ?? "" }, set: { values[field.key] = $0; if field.type == "secret" && $0.isEmpty && !reset.contains(field.key) { changed.remove(field.key) } else { changed.insert(field.key) } })
                        if field.type == "secret" { SecureField("输入新值才修改", text: binding) } else { TextField("未配置", text: binding) }
                        Toggle("恢复默认", isOn: Binding(get: { reset.contains(field.key) }, set: { if $0 { reset.insert(field.key) } else { reset.remove(field.key) }; if field.type == "secret" && !reset.contains(field.key) && (values[field.key] ?? "").isEmpty { changed.remove(field.key) } else { changed.insert(field.key) } }))
                    }.disabled(busy)
                }
            } }
            HStack {
                Button("关闭") { values.removeAll(); dismiss() }.disabled(busy)
                Button("验证并预览") { Task { busy = true; defer { busy = false }; do { let data = try await host.settingsPreview(bodyInput()); guard let value = try JSONSerialization.jsonObject(with: data) as? [String: Any], let changes = value["changes"] as? [[String: Any]] else { return }; preview = changes.map { "\($0["label"] ?? ""): \($0["before"] ?? "未配置") → \($0["after"] ?? "默认")" }.joined(separator: "\n"); confirm = true } catch { self.error = error.localizedDescription } } }.disabled(busy || changed.isEmpty)
            }
        }.padding(20).frame(minWidth: 650, minHeight: 550)
        .task { do { _ = try await host.tool("init"); snapshot = try JSONDecoder().decode(NodeSettingsSnapshot.self, from: await host.tool("settings-read")); for field in snapshot?.settings ?? [] { values[field.key] = field.value ?? "" } } catch { self.error = error.localizedDescription } }
        .alert("应用并重启节点？", isPresented: $confirm) { Button("取消", role: .cancel) {} ; Button("应用") { Task { busy = true; defer { busy = false }; do { try await host.applyNodeSettings(bodyInput()); values.removeAll(); dismiss() } catch { self.error = error.localizedDescription } } } } message: { Text(preview) }
    }
}
