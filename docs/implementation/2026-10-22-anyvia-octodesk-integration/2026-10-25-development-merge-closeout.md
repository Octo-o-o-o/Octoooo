# 2026-10-25 开发源码整合收口

范围：用户明确本版不发包，以整理工作区、继续开发为目标；GitHub Actions跳过，打包/安装/签名及剩余发布验证延期。安全、预算、默认拒绝、未知结果与完整联合验收分母不变。本记录追加并优先于此前收拢快照。

## 源码与主线入口

本轮已复核源码基点为 `1b9966cd73145dfe4fa70278cf52ddb4e1a596a5`，保全于 `codex/local-main-candidate-20261025`；主线整合后核main包含该提交。最终合并、推送与清理实际回执见本机 `artifacts/local-merge-20261025/final.json`。PR9已先行合并为 `d4f54f8c10f7006ec750f3f08a4188d88c771c26`。原主候选432及各Windows/Mac/草稿保全分支继续保留。

修复关闭了旧schema1导入/outbox、opaque Native实例ID后续查询与归档、依赖ignored artifacts的迁移fixture、生成前只读palette/wiring检查。正常clone另发现两份历史manifest及原AuthGC source.txt被Git规范化换行；恢复原pin字节、增加精确-text/CRLF规则及暂存正反例，未改任何pin、发布tar或产品鉴权。回滚fixture将私有备份mode设为0600，保留独立witness拒绝断言。

独立只读上下文对最终1b996源码增量与Linux源码绑定复核无新问题，并按用户新的非发布范围给出本轮开发源码ACCEPT；不授予发布或联合验收资格。

## 实际验证

| 项目 | 实际结果与限制 |
|---|---|
| Windows完整core gate:full | 2026-10-25 10:42:03–11:34:00+08 exit0/sourceDrift=[]；Node3563 PASS/原30skip，tooling333、smoke7、native10、Chromium199、test-inbox E2E。验证实际冻结工作字节a196a524…，其后增量另行补验。管理员审计7c7576c200a946d2b60d0b0f5e5e1521 |
| 最终增量 | 3文件9测试、lint、根/示例/Web types通过；Git暂存diff和secret扫描通过。14历史manifest+114tracked迁移输入暂存往返及移除保全/额外空格/EOF空行反例保留 |
| 三类仓外消费者 | architecture-package14检查、delivery、workspace-packages9检查分别exit0；后两者sourceDrift=[]。均为独立安装/合成行为，不是真实Native |
| Mac完整gate:full | 12:18:22–12:37:59+08 exit0/sourceDrift=[]，log SHA d7290a505897b0ea4393da230cc8d5dc515dae38405ce3227205264cb90b0c47；beforeManifest7873d5a6…绑定最终字节候选。选现有canonical OpenSSL/Docker，测试进程隔离继承代理选项；系统设置未改 |
| Android / Apple core | Android原七项任务在独立Gradle缓存下全部通过（186 tasks）；原缓存worker失败保留。Swift core通过；不是签名/安装/真机 |
| Linux显示端 | 完整原isolated流程exit0；Qt/qmake仍GCC，原CXX入口的sanitizer harness用Clang23.1.5，ASan/UBSan和断言保留。同flags正常程序0、越界反例1并报heap-buffer-overflow；源test_core.cpp SHA5ab6df…与最终Git一致 |

Mac原631正常clone因冻结manifest字节不一致而FAIL；Windows原工作副本残留正确CRLF不能抵销该FAIL。后续修复与Mac完整结果分别保存。GCC12/Clang14在ASLR32环境的空程序启动失败、Linux848MB重复ASan日志及停止exit137均保留；压缩包已核解压SHA。采用新工具链符合原CXX入口，没有更改宿主ASLR。相关上游修复见[LLVM allocator修复](https://github.com/llvm/llvm-project/commit/fb77ca05ffb4f8e666878f2f6718a9fb4d686839)。

## 明确延期与保留

Windows打包原生绑定被既有tsx进程占用而LNK1104；独立源码clone品牌检查在原交接README.txt报checksum mismatch。原用户已有Anyvia0.1.3正式安装，原安装测试要求保留并使用独立测试用户，Sandbox实查Disabled。按本轮不发包决定，以上、未完成的Firefox/WebKit、安装/重装/卸载、签名及发布检查延期，不伪装PASS。下一次实际发包前恢复这些入口。

Native本轮合并0，main仍3c78e4a18a34ee9a7485eef55151322a61fe1e72；r439/primary/overlay等候选均在已推保全分支。生产FAIL40、DataQuery等实际源码测试失败及缺完整独立复核仍保留。Anyvia接受不能替代Native接受。

原私配置/DB/密钥/profile与必要证据继续同机受限保全，原冷备/在线一致性备份及实际恢复结果不改写。旧归属其他聊天的7个managed worktree及自动审批拒绝删除的private verifier仍保留，不绕过归属/审批限制。新临时检查目录在源码/证据恢复核验后清理；活动进程引用的共享原生绑定保持原位。

整体仍IN_PROGRESS；30项完整J/P NOT_RUN，真实Native/模型0，72h未开始。唯一下一入口是[一次有界真实任务Prompt](2026-10-25-ONE-BOUNDED-TASK-CONTINUE.md)。本轮没有新邀请、UV或真实模型调用。
