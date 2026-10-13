# P1 代码独立检查原稿

评审：fresh、只读 `/root/p1_code_review`。原始 RED 保留；后续修复另记，不覆盖此报告。评审读取早期 13 组测试快照，随后作者增加了测试。

**结论：RED，发现 1 项 P1 新增的功能缺陷，建议修复后复核。**

- **[P2] 刷新回执不更新暂停状态，恢复后的会话仍无法继续输入。** [tasks.tsx:86](C:/WorkSpace/Octoooo/apps/web/src/device/tasks.tsx:86) 用首次 catalog 的 `selected.paused` 禁用发送，录音同样在第 98 行禁用。触发：进入页面时会话暂停 → 按提示在原端恢复 → 返回点击“核对回执”，甚至切换其他会话再切回。第 48、61 行虽然取得包含最新 `session.paused` 的 queue 响应，却只保存 messages，因此一直显示“已暂停”，只能离开页面重新挂载。反向变化也不会更新 UI。网关确实支持恢复并将 paused 清零（`apps/gateway/src/adapters/sqlite/agent-input.ts:111`）。建议合并 queue 返回的 session 状态，并补充暂停→恢复与运行→暂停的交互测试。

**已覆盖：** 方案 v2、实现差异、Tasks 请求/草稿状态、共享录音生命周期、导航/菜单、DevicePresentation 卸载与在途播放保护、真实网关 queue/receipt/暂停合同，以及现有 13 组浏览器测试源码和结果记录。同步 flight 锁、同 ID 重试、Microphone keyed 卸载及 capture 身份检查、首页不挂载播放器的实现未发现新增实质漏洞。未改文件、未执行评审材料中的命令。

**证据边界：** 13 组通过属于作者提供的真实组件＋确定性传输/音频夹具证据，本次没有独立重跑。晚到权限许可、录音期间权限撤销、页面隐藏/卸载等路径有代码保护，但现有测试未逐项覆盖；旧默认入口完整回归也未运行。真实 Agent、ASR、麦克风、移动端系统中断及九类硬件均未验，不能据此称完整 P1 运行验收 GREEN。
