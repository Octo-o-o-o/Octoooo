import AppKit

@MainActor enum SettingsFiles {
    private static func secret(_ title: String, confirmation: Bool = false) -> String? {
        let alert=NSAlert(); alert.messageText=title; alert.informativeText="口令至少12字符。不会保存到命令行或配置。"; alert.addButton(withTitle:"继续");alert.addButton(withTitle:"取消")
        let view=NSStackView();view.orientation = .vertical;let first=NSSecureTextField(),second=NSSecureTextField();first.placeholderString="文件口令";second.placeholderString="再次输入口令";view.addArrangedSubview(first);if confirmation {view.addArrangedSubview(second)};view.frame=NSRect(x:0,y:0,width:440,height:confirmation ? 64 : 28);alert.accessoryView=view
        guard alert.runModal() == .alertFirstButtonReturn, first.stringValue.count>=12, !confirmation || first.stringValue==second.stringValue else { return nil };let result=first.stringValue;first.stringValue="";second.stringValue="";return result
    }
    private static func select(_ fields:[[String:Any]], exporting:Bool) -> (keys:[String],credentials:[String],mode:String)? {
        let alert=NSAlert();alert.messageText=exporting ? "选择备份参数" : "选择恢复参数"
        alert.informativeText=exporting ? "默认不选择密钥。选中密钥会将它包含在加密文件中。" : "默认不恢复密钥。主动选中密钥表示重新绑定同一API地址或应用身份，有效性仍需连接测试。机器路径、命令及授权在目标机重新配置。"
        alert.addButton(withTitle:"继续");alert.addButton(withTitle:"取消")
        let stack=NSStackView();stack.orientation = .vertical;stack.alignment = .leading
        var buttons:[(NSButton,String,Bool)]=[]
        for field in fields {
            guard let key=field["key"] as? String,let label=field["label"] as? String else {continue}
            let secret=exporting ? field["type"] as? String == "secret" : field["secret"] as? Bool == true, portable=field["portable"] as? Bool == true
            if exporting && field["configured"] as? Bool != true {continue}; if !exporting && !portable && !secret {continue}
            let button=NSButton(checkboxWithTitle:label+(secret ? " [密钥：单独选择]" : portable ? "" : " [仅参考]"),target:nil,action:nil);button.state=portable && !secret ? .on : .off;stack.addArrangedSubview(button);buttons.append((button,key,secret))
        }
        let replace=NSButton(checkboxWithTitle:"replace：覆盖选中项（否则merge保留目标已有值）",target:nil,action:nil);if !exporting {stack.addArrangedSubview(replace)}
        stack.frame=NSRect(x:0,y:0,width:600,height:max(80,buttons.count*24+40));let scroll=NSScrollView(frame:NSRect(x:0,y:0,width:620,height:360));scroll.hasVerticalScroller=true;scroll.documentView=stack;alert.accessoryView=scroll
        guard alert.runModal() == .alertFirstButtonReturn else {return nil};let selected=buttons.filter{$0.0.state == .on};guard !selected.isEmpty else {return nil};return(selected.map{$0.1},selected.filter{$0.2}.map{$0.1},replace.state == .on ? "replace" : "merge")
    }
    static func tailscale(_ host:GatewayHost) async throws {
        _ = try await host.tool("init");let data=try await host.tailscaleAccess(["action":"preview"]);guard let result=try JSONSerialization.jsonObject(with:data) as? [String:Any] else {return};let alert=NSAlert();alert.messageText="Tailscale 接入";alert.informativeText="向 tailnet 开放完整网关远程管理入口（Owner/Source/设备接口仍要求各自凭据）：\(result["url"] ?? result["message"] ?? "")。不会开启 Funnel。";alert.addButton(withTitle:"启用");alert.addButton(withTitle:"取消");if result["owned"] as? Bool == true { alert.addButton(withTitle:"停止此映射") };let response=alert.runModal();guard result["supported"] as? Bool == true,response != .alertSecondButtonReturn else {return};_ = try await host.tailscaleAccess(["action":response == .alertThirdButtonReturn ? "disable" : "apply","expected":result["expected"] ?? ""])
    }
    static func export(_ host:GatewayHost) async throws {
        _ = try await host.tool("init");let data=try await host.tool("settings-read");guard let snapshot=try JSONSerialization.jsonObject(with:data) as? [String:Any],let fields=snapshot["settings"] as? [[String:Any]],let selection=select(fields,exporting:true),let phrase=secret("加密配置包",confirmation:true) else {return}
        let picker=NSSavePanel();picker.nameFieldStringValue="Anyvia-settings.avs";guard picker.runModal() == .OK,let url=picker.url else {return}
        _ = try await host.settingsTransfer(["action":"export","path":url.path,"phrase":phrase,"confirmation":phrase,"keys":selection.keys]);let alert=NSAlert();alert.messageText="所选参数已加密保存";alert.runModal()
    }
    static func restore(_ host:GatewayHost) async throws {
        _ = try await host.tool("init");let picker=NSOpenPanel();picker.canChooseDirectories=false;picker.allowsMultipleSelection=false;guard picker.runModal() == .OK,let url=picker.url,let phrase=secret("解锁配置包") else {return}
        let initial=try await host.settingsTransfer(["action":"preview","path":url.path,"phrase":phrase]);guard let initialObject=try JSONSerialization.jsonObject(with:initial) as? [String:Any],let fields=initialObject["fields"] as? [[String:Any]],let selection=select(fields,exporting:false) else {return}
        var body:[String:Any]=["action":"preview","path":url.path,"phrase":phrase,"keys":selection.keys,"confirmedCredentials":selection.credentials,"mode":selection.mode]
        let preview=try await host.settingsTransfer(body);guard let result=try JSONSerialization.jsonObject(with:preview) as? [String:Any],let changes=result["changes"] as? [[String:Any]] else {return}
        let alert=NSAlert();alert.messageText=changes.isEmpty ? "没有可应用的变更" : "确认恢复配置并重启节点？";alert.informativeText=changes.map{"\($0["label"] ?? ""): \($0["before"] ?? "未配置") → \($0["after"] ?? "默认")"}.joined(separator:"\n");alert.addButton(withTitle:changes.isEmpty ? "关闭" : "应用");alert.addButton(withTitle:"取消");guard alert.runModal() == .alertFirstButtonReturn,!changes.isEmpty else {return}
        body["action"]="apply";body["expectedRevision"]=result["revision"];body["archiveSha256"]=result["archiveSha256"];try await host.applyNodeSettings(body,imported:true)
    }
}
