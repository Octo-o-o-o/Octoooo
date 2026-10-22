import SwiftUI

private struct ProfileRow: Identifiable {
    let path: [String]; let value: Any
    var id: String { path.joined(separator: "/") }
    var label: String { path.isEmpty ? "Profiles" : path.joined(separator: " · ") }
}
struct AgentProfilesView: View {
    @ObservedObject var host: GatewayHost
    @Environment(\.dismiss) private var dismiss
    @State private var kinds: [[String: Any]] = []
    @State private var key = ""
    @State private var revision = ""
    @State private var document: Any = [String: Any]()
    @State private var busy = false
    @State private var error = ""
    @State private var confirm = false
    private var kind: [String: Any] { kinds.first { $0["key"] as? String == key } ?? [:] }
    private var rows: [ProfileRow] {
        var result: [ProfileRow] = []
        func walk(_ value: Any, _ path: [String]) {
            result.append(ProfileRow(path: path, value: value))
            if let object = value as? [String: Any] { for key in object.keys.sorted() { walk(object[key]!, path + [key]) } }
            else if let array = value as? [Any] { for (index, entry) in array.enumerated() { walk(entry, path + [String(index)]) } }
        }
        walk(document, []); return result
    }
    private func changed(_ source: Any, _ path: ArraySlice<String>, _ update: (Any) -> Any) -> Any {
        guard let key = path.first else { return update(source) }
        if var object = source as? [String: Any], let value = object[key] { object[key] = changed(value, path.dropFirst(), update); return object }
        if var array = source as? [Any], let index = Int(key), array.indices.contains(index) { array[index] = changed(array[index], path.dropFirst(), update); return array }
        return source
    }
    private func set(_ path: [String], _ update: (Any) -> Any) { document = changed(document, path[...], update) }
    @MainActor private func load() async throws {
        let data = try await host.localConfiguration("agent-profile", ["action": "read", "key": key])
        let result = try JSONSerialization.jsonObject(with: data) as! [String: Any]
        revision = result["revision"] as? String ?? ""; document = result["document"]!; error = ""
    }
    @ViewBuilder private func row(_ entry: ProfileRow) -> some View {
        VStack(alignment: .leading) {
            Text(entry.label).font(.caption).foregroundStyle(.secondary)
            if let array = entry.value as? [Any] {
                HStack {
                    Button("添加条目") { var next = array; let template = (kind["template"] as? [Any])?.first; next.append(array.first ?? (entry.path.isEmpty ? template : nil) ?? (entry.path.last == "files" ? ["path": "/replace-me", "sha256": ""] as Any : "")); set(entry.path) { _ in next } }
                    if !array.isEmpty { Button("删除最后一项") { var next = array; next.removeLast(); set(entry.path) { _ in next } } }
                }
            } else if let object = entry.value as? [String: Any] {
                if entry.path.last == "grok", let nested = (kind["nestedOptional"] as? [String: [String: Any]])?["grok"] {
                    Button(object["proxy"] == nil ? "添加 Grok 本机代理（请核对端口）" : "移除 Grok 本机代理") { var next = object; if next["proxy"] == nil { next["proxy"] = nested["proxy"] } else { next.removeValue(forKey: "proxy") }; set(entry.path) { _ in next } }
                }
                if let optional = kind["optional"] as? [String: Any], object["root"] != nil {
                    HStack { ForEach(optional.keys.sorted(), id: \.self) { name in Button(object[name] == nil ? "添加 \(name)" : "移除 \(name)") { var next = object; if next[name] == nil { next[name] = optional[name] } else { next.removeValue(forKey: name) }; set(entry.path) { _ in next } } } }
                }
            } else {
                let binding = Binding<String>(get: { String(describing: entry.value) }, set: { text in set(entry.path) { old in if old is NSNumber { return Int(text) ?? old }; return text } })
                if ["token", "bindingKey"].contains(entry.path.last ?? "") { SecureField("留空保留已有密钥", text: binding) }
                else { TextField(entry.path.last ?? "值", text: binding) }
            }
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Agent profile 编辑器").font(.title2)
            Text("逐字段配置本机路径和运行参数，保存后沿用运行时校验并重启。登录、工具授权及真实隔离验证继续在原连接页面完成。OpenClaw 密钥留空保持。").font(.caption).fixedSize(horizontal: false, vertical: true)
            Picker("Agent 类型", selection: $key) { ForEach(kinds.compactMap { $0["key"] as? String }, id: \.self) { item in Text(kinds.first { $0["key"] as? String == item }?["label"] as? String ?? item).tag(item) } }
            ScrollView { VStack(alignment: .leading, spacing: 10) { ForEach(rows) { entry in row(entry) } } }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            HStack { Button("按类型模板重建表单") { document = kind["template"] ?? [String: Any](); error = "已重建未保存表单，请填写实际值后验证保存。" }; Button("关闭") { dismiss() }; Button("验证、保存并重启") { confirm = true } }
        }.padding(24).frame(width: 700, height: 640).disabled(busy).interactiveDismissDisabled(busy)
        .task { do { _ = try await host.tool("init"); let data = try await host.localConfiguration("agent-profile", ["action": "list"]); let result = try JSONSerialization.jsonObject(with: data) as! [String: Any]; kinds = (result["kinds"] as? [[String: Any]] ?? []).filter { $0["available"] as? Bool == true }; key = kinds.first?["key"] as? String ?? "" } catch { self.error = error.localizedDescription } }
        .onChange(of: key) { _ in Task { busy = true; defer { busy = false }; do { try await load() } catch { self.error = error.localizedDescription } } }
        .alert("保存并重启此 App 拥有的节点？", isPresented: $confirm) {
            Button("取消", role: .cancel) {}
            Button("保存") { Task { busy = true; defer { busy = false }; do { let data = try await host.localConfiguration("agent-profile", ["action": "stage", "key": key, "expectedRevision": revision, "document": document]); let input = try JSONSerialization.jsonObject(with: data) as! [String: Any]; try await host.applyNodeSettings(input); dismiss() } catch { self.error = error.localizedDescription } } }
        }
    }
}
